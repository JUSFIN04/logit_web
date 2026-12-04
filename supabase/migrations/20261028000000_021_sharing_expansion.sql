-- Additive folder inheritance: explicit grants add access without hiding
-- inherited access. Set inherit_permissions=false to restrict a child.
alter table public.folders
  add column inherit_permissions boolean not null default true;

alter table public.documents
  add column inherit_permissions boolean not null default true;

alter table public.permissions
  drop constraint permissions_entity_table_check;

alter table public.permissions
  add constraint permissions_entity_table_check
  check (entity_table in ('folders', 'documents', 'calendars', 'tags')),
  add column can_interact boolean not null default false,
  add column can_moderate boolean not null default false;

create table public.share_links (
  id uuid primary key default gen_random_uuid(),
  entity_table text not null
    check (entity_table in ('folders', 'documents', 'calendars', 'tags')),
  entity_id uuid not null,
  token_hash text not null unique check (length(token_hash) = 64),
  access_code_hash text,
  require_sign_in boolean not null default false,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index share_links_entity_idx
  on public.share_links (entity_table, entity_id);
create index share_links_expiration_idx
  on public.share_links (expires_at)
  where expires_at is not null and revoked_at is null;

alter table public.share_links enable row level security;
revoke all on public.share_links from anon, authenticated;

create table public.share_link_attempts (
  link_id uuid primary key references public.share_links(id) on delete cascade,
  attempts integer not null default 0,
  window_started_at timestamptz not null default now()
);

alter table public.share_link_attempts enable row level security;
revoke all on public.share_link_attempts from anon, authenticated;

create or replace function private.hash_share_access_code(p_code text)
returns text
language plpgsql security definer
set search_path = '' as $$
declare
  v_schema text;
  v_hash text;
begin
  select namespace.nspname into v_schema
  from pg_catalog.pg_extension extension
  join pg_catalog.pg_namespace namespace on namespace.oid = extension.extnamespace
  where extension.extname = 'pgcrypto';
  if v_schema is null then raise exception 'pgcrypto is required for access codes'; end if;
  execute format('select %I.crypt($1, %I.gen_salt($2))', v_schema, v_schema)
    into v_hash using p_code, 'bf';
  return v_hash;
end;
$$;

create or replace function private.verify_share_access_code(p_code text, p_hash text)
returns boolean
language plpgsql security definer
set search_path = '' as $$
declare
  v_schema text;
  v_matches boolean;
begin
  select namespace.nspname into v_schema
  from pg_catalog.pg_extension extension
  join pg_catalog.pg_namespace namespace on namespace.oid = extension.extnamespace
  where extension.extname = 'pgcrypto';
  if v_schema is null then raise exception 'pgcrypto is required for access codes'; end if;
  execute format('select %I.crypt($1, $2) = $2', v_schema)
    into v_matches using p_code, p_hash;
  return v_matches;
end;
$$;

create or replace function private._acl_check(
  p_table text,
  p_id uuid,
  p_role acl_role,
  p_uid uuid
) returns boolean
language plpgsql security definer
set search_path = '' as $$
declare
  v_owner uuid;
  v_visibility public.visibility_level;
  v_parent_id uuid;
  v_inherit boolean := true;
  v_exists boolean := false;
begin
  if p_table = 'sections' then
    select document_id into v_parent_id from public.sections where id = p_id;
    if v_parent_id is null then return false; end if;
    return private._acl_check('documents', v_parent_id, p_role, p_uid);
  elsif p_table = 'document_items' then
    select document_id into v_parent_id
    from public.document_items where id = p_id and deleted_at is null;
    if v_parent_id is null then return false; end if;
    return private._acl_check('documents', v_parent_id, p_role, p_uid);
  elsif p_table = 'calendar_events' then
    select calendar_id into v_parent_id
    from public.calendar_events where id = p_id and deleted_at is null;
    if v_parent_id is null then return false; end if;
    return private._acl_check('calendars', v_parent_id, p_role, p_uid);
  end if;

  if p_table = 'tags' then
    select created_by, visibility, is_active
      into v_owner, v_visibility, v_exists
    from public.tags
    where id = p_id;
  else
    execute format(
      'select owner_id, visibility, true
       from public.%I
       where id = $1 and deleted_at is null',
      p_table
    ) into v_owner, v_visibility, v_exists using p_id;
  end if;

  if not coalesce(v_exists, false) then return false; end if;
  if v_owner = p_uid then return true; end if;
  if private.role_rank(p_role) = 4 then return false; end if;

  if p_role = 'viewer'
    and v_visibility in ('public', 'unlisted')
  then return true; end if;

  if exists (
    select 1
    from public.permissions perm
    where perm.entity_table = p_table
      and perm.entity_id = p_id
      and (perm.expires_at is null or perm.expires_at > now())
      and private.role_rank(perm.role) >= private.role_rank(p_role)
      and (
        (perm.principal_type = 'user' and perm.principal_id = p_uid)
        or (
          perm.principal_type = 'group'
          and exists (
            select 1
            from public.group_members gm
            join public.groups g on g.id = gm.group_id
            where gm.group_id = perm.principal_id
              and gm.profile_id = p_uid
              and g.deleted_at is null
          )
        )
      )
  ) then return true; end if;

  if p_table = 'documents' then
    select folder_id, inherit_permissions
      into v_parent_id, v_inherit
    from public.documents
    where id = p_id and deleted_at is null;
  elsif p_table = 'folders' then
    select parent_id, inherit_permissions
      into v_parent_id, v_inherit
    from public.folders
    where id = p_id and deleted_at is null;
  end if;

  if v_parent_id is not null and v_inherit then
    return private._acl_check('folders', v_parent_id, p_role, p_uid);
  end if;

  return false;
end;
$$;

create or replace function private.has_access(
  p_table text,
  p_id uuid,
  p_role acl_role
) returns boolean
language plpgsql security definer
set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_parent_id uuid;
begin
  if v_uid is null or p_id is null then return false; end if;

  case p_table
    when 'folders', 'documents', 'calendars', 'tags' then
      return private._acl_check(p_table, p_id, p_role, v_uid);
    when 'calendar_events', 'sections', 'document_items' then
      return private._acl_check(p_table, p_id, p_role, v_uid);
    else
      return false;
  end case;
end;
$$;

create or replace function public.search_tags(
  p_query text,
  p_category text default null,
  p_limit int default 20,
  p_scope_ids uuid[] default null
) returns table (
  id uuid,
  code text,
  label text,
  description text,
  category text,
  color text,
  icon text,
  usage_count int,
  scope text,
  scope_entity_id uuid,
  created_by uuid,
  matched_via text
)
language sql stable security definer
set search_path = '' as $$
  select * from (
    select distinct on (m.id)
      m.id, m.code, m.label, m.description, m.category, m.color, m.icon,
      m.usage_count, m.scope, m.scope_entity_id, m.created_by, m.matched_via
    from (
      select t.*, 'label'::text as matched_via
      from public.tags t
      where t.code ilike '%' || p_query || '%'
        or t.label ilike '%' || p_query || '%'
        or to_tsvector('english', coalesce(t.label, '') || ' ' || coalesce(t.description, ''))
          @@ websearch_to_tsquery('english', p_query)
      union all
      select t.*, 'synonym'::text
      from public.tag_synonyms ts
      join public.tags t on t.id = ts.tag_id
      where ts.synonym ilike '%' || p_query || '%'
    ) m
    where m.is_active
      and (p_category is null or m.category = p_category)
      and case m.scope
        when 'global' then m.visibility in ('public', 'unlisted')
        when 'local' then m.scope_entity_id = any(coalesce(p_scope_ids, '{}'::uuid[]))
          and (
            private.tag_visible(m.scope, m.created_by, m.visibility,
                                m.scope_entity_kind, m.scope_entity_id)
            or private.has_access('tags', m.id, 'viewer')
          )
        else m.created_by = auth.uid()
          or private.has_access('tags', m.id, 'viewer')
      end
    order by m.id, m.matched_via
  ) results
  order by (results.created_by = auth.uid()) desc nulls last, results.usage_count desc
  limit p_limit;
$$;

create or replace function public.get_entity_tags(p_entity_id uuid)
returns table (
  tag_id uuid,
  code text,
  label text,
  category text,
  color text,
  icon text,
  scope text,
  scope_entity_id uuid,
  added_by uuid,
  added_at timestamptz
)
language sql stable security definer
set search_path = '' as $$
  select t.id, t.code, t.label, t.category, t.color, t.icon,
    t.scope, t.scope_entity_id, et.added_by, et.added_at
  from public.entity_tags et
  join public.tags t on t.id = et.tag_id
  where et.entity_id = p_entity_id
    and t.is_active
    and (
      private.tag_visible(t.scope, t.created_by, t.visibility,
                          t.scope_entity_kind, t.scope_entity_id)
      or private.has_access('tags', t.id, 'viewer')
    )
  order by et.added_at;
$$;

create or replace function private.visible_entity_tags(p_entity_id uuid)
returns jsonb
language sql stable security definer
set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'tag_id', t.id, 'code', t.code, 'label', t.label,
    'category', t.category, 'color', t.color, 'scope', t.scope
  ) order by t.label), '[]'::jsonb)
  from public.entity_tags et
  join public.tags t on t.id = et.tag_id
  where et.entity_id = p_entity_id
    and t.is_active
    and (
      private.tag_visible(t.scope, t.created_by, t.visibility,
                          t.scope_entity_kind, t.scope_entity_id)
      or private.has_access('tags', t.id, 'viewer')
    );
$$;

create or replace function private.can_interact(
  p_table text,
  p_id uuid,
  p_uid uuid
) returns boolean
language plpgsql stable security definer
set search_path = '' as $$
declare
  v_parent_id uuid;
  v_inherit boolean := false;
begin
  if p_uid is null or p_id is null
    or p_table not in (
      'folders', 'documents', 'calendars', 'tags',
      'calendar_events', 'sections', 'document_items'
    ) then return false; end if;
  if private._acl_check(p_table, p_id, 'editor', p_uid) then return true; end if;

  if exists (
    select 1
    from public.permissions perm
    where perm.entity_table = p_table
      and perm.entity_id = p_id
      and perm.can_interact
      and (perm.expires_at is null or perm.expires_at > now())
      and (
        (perm.principal_type = 'user' and perm.principal_id = p_uid)
        or (
          perm.principal_type = 'group'
          and exists (
            select 1 from public.group_members gm
            join public.groups g on g.id = gm.group_id
            where gm.group_id = perm.principal_id
              and gm.profile_id = p_uid
              and g.deleted_at is null
          )
        )
      )
  ) then return true; end if;

  if p_table = 'sections' then
    select document_id into v_parent_id from public.sections where id = p_id;
    return v_parent_id is not null
      and private.can_interact('documents', v_parent_id, p_uid);
  elsif p_table = 'document_items' then
    select document_id into v_parent_id
    from public.document_items where id = p_id and deleted_at is null;
    return v_parent_id is not null
      and private.can_interact('documents', v_parent_id, p_uid);
  elsif p_table = 'calendar_events' then
    select calendar_id into v_parent_id
    from public.calendar_events where id = p_id and deleted_at is null;
    return v_parent_id is not null
      and private.can_interact('calendars', v_parent_id, p_uid);
  elsif p_table = 'documents' then
    select folder_id, inherit_permissions into v_parent_id, v_inherit
    from public.documents where id = p_id;
  elsif p_table = 'folders' then
    select parent_id, inherit_permissions into v_parent_id, v_inherit
    from public.folders where id = p_id;
  end if;

  return v_inherit and v_parent_id is not null
    and private._acl_check(p_table, p_id, 'viewer', p_uid)
    and private.can_interact('folders', v_parent_id, p_uid);
end;
$$;

create or replace function private.can_moderate(
  p_table text,
  p_id uuid,
  p_uid uuid
) returns boolean
language plpgsql stable security definer
set search_path = '' as $$
declare
  v_parent_id uuid;
  v_inherit boolean := false;
begin
  if p_uid is null or p_id is null
    or p_table not in (
      'folders', 'documents', 'calendars', 'tags',
      'calendar_events', 'sections', 'document_items'
    ) then return false; end if;
  if private._acl_check(p_table, p_id, 'admin', p_uid) then return true; end if;

  if exists (
    select 1
    from public.permissions perm
    where perm.entity_table = p_table
      and perm.entity_id = p_id
      and perm.can_moderate
      and (perm.expires_at is null or perm.expires_at > now())
      and (
        (perm.principal_type = 'user' and perm.principal_id = p_uid)
        or (
          perm.principal_type = 'group'
          and exists (
            select 1 from public.group_members gm
            join public.groups g on g.id = gm.group_id
            where gm.group_id = perm.principal_id
              and gm.profile_id = p_uid
              and g.deleted_at is null
          )
        )
      )
  ) then return true; end if;

  if p_table = 'sections' then
    select document_id into v_parent_id from public.sections where id = p_id;
    return v_parent_id is not null
      and private.can_moderate('documents', v_parent_id, p_uid);
  elsif p_table = 'document_items' then
    select document_id into v_parent_id
    from public.document_items where id = p_id and deleted_at is null;
    return v_parent_id is not null
      and private.can_moderate('documents', v_parent_id, p_uid);
  elsif p_table = 'calendar_events' then
    select calendar_id into v_parent_id
    from public.calendar_events where id = p_id and deleted_at is null;
    return v_parent_id is not null
      and private.can_moderate('calendars', v_parent_id, p_uid);
  elsif p_table = 'documents' then
    select folder_id, inherit_permissions into v_parent_id, v_inherit
    from public.documents where id = p_id;
  elsif p_table = 'folders' then
    select parent_id, inherit_permissions into v_parent_id, v_inherit
    from public.folders where id = p_id;
  else
    return false;
  end if;

  return v_inherit and v_parent_id is not null
    and private._acl_check(p_table, p_id, 'viewer', p_uid)
    and private.can_moderate('folders', v_parent_id, p_uid);
end;
$$;

create or replace function public.get_entity_inheritance(p_table text, p_id uuid)
returns boolean
language plpgsql security definer
set search_path = '' as $$
declare
  v_inherit boolean;
begin
  if p_table not in ('folders', 'documents')
    or not private.has_access(p_table, p_id, 'admin') then
    raise exception 'You do not have permission to manage this item';
  end if;
  if p_table = 'folders' then
    select inherit_permissions into v_inherit from public.folders where id = p_id;
  else
    select inherit_permissions into v_inherit from public.documents where id = p_id;
  end if;
  return v_inherit;
end;
$$;

create or replace function public.can_manage_entity(p_table text, p_id uuid)
returns boolean
language sql stable security definer
set search_path = '' as $$
  select p_table in ('folders', 'documents', 'calendars', 'tags')
    and private.has_access(p_table, p_id, 'admin');
$$;

create or replace function public.get_manageable_entity_ids(p_table text)
returns setof uuid
language plpgsql stable security definer
set search_path = '' as $$
begin
  if p_table not in ('folders', 'documents', 'calendars', 'tags') then
    raise exception 'Unsupported shareable entity type';
  end if;
  if p_table = 'tags' then
    return query
      select t.id from public.tags t
      where t.is_active and private.has_access('tags', t.id, 'admin');
  else
    return query execute format(
      'select id from public.%I
       where deleted_at is null and private.has_access(%L, id, ''admin'')',
      p_table, p_table
    );
  end if;
end;
$$;

create or replace function public.get_editable_entity_ids(p_table text)
returns setof uuid
language plpgsql stable security definer
set search_path = '' as $$
begin
  if p_table not in ('folders', 'documents', 'calendars', 'tags') then
    raise exception 'Unsupported shareable entity type';
  end if;
  if p_table = 'tags' then
    return query
      select t.id from public.tags t
      where t.is_active and private.has_access('tags', t.id, 'editor');
  else
    return query execute format(
      'select id from public.%I
       where deleted_at is null and private.has_access(%L, id, ''editor'')',
      p_table, p_table
    );
  end if;
end;
$$;

create or replace function public.set_entity_inheritance(
  p_table text,
  p_id uuid,
  p_inherit boolean
) returns void
language plpgsql security definer
set search_path = '' as $$
begin
  if p_table not in ('folders', 'documents')
    or not private.has_access(p_table, p_id, 'admin') then
    raise exception 'You do not have permission to manage this item';
  end if;
  if p_table = 'folders' then
    update public.folders set inherit_permissions = p_inherit where id = p_id;
  else
    update public.documents set inherit_permissions = p_inherit where id = p_id;
  end if;
end;
$$;

create or replace function public.share_entity_capability(
  p_table text,
  p_id uuid,
  p_principal_type principal_type,
  p_principal_id uuid,
  p_role acl_role,
  p_can_interact boolean default false,
  p_can_moderate boolean default false,
  p_expires_at timestamptz default null
) returns public.permissions
language plpgsql security definer
set search_path = '' as $$
declare
  v_result public.permissions;
begin
  if p_table not in ('folders', 'documents', 'calendars', 'tags')
    or not private.has_access(p_table, p_id, 'admin') then
    raise exception 'You do not have permission to share this item';
  end if;
  if p_role = 'owner' then
    raise exception 'Ownership transfer is a separate action';
  end if;
  if p_principal_type = 'user' and p_principal_id = auth.uid() then
    raise exception 'You cannot share an item with yourself';
  end if;
  if p_principal_type = 'group' and not exists (
    select 1 from public.groups g
    where g.id = p_principal_id and g.deleted_at is null
  ) then
    raise exception 'Group not found';
  end if;
  if p_expires_at is not null and p_expires_at <= now() then
    raise exception 'Expiration must be in the future';
  end if;

  insert into public.permissions (
    entity_table, entity_id, principal_type, principal_id,
    role, can_interact, can_moderate, expires_at, granted_by
  ) values (
    p_table, p_id, p_principal_type, p_principal_id,
    p_role, p_can_interact, p_can_moderate, p_expires_at, auth.uid()
  )
  on conflict (entity_table, entity_id, principal_type, principal_id)
  do update set
    role = excluded.role,
    can_interact = excluded.can_interact,
    can_moderate = excluded.can_moderate,
    expires_at = excluded.expires_at,
    granted_by = excluded.granted_by
  returning * into v_result;
  return v_result;
end;
$$;

create or replace function public.revoke_entity_access(
  p_table text,
  p_id uuid,
  p_principal_type principal_type,
  p_principal_id uuid
) returns void
language plpgsql security definer
set search_path = '' as $$
begin
  if not private.has_access(p_table, p_id, 'admin') then
    raise exception 'You do not have permission to revoke access';
  end if;
  delete from public.permissions
  where entity_table = p_table
    and entity_id = p_id
    and principal_type = p_principal_type
    and principal_id = p_principal_id;
end;
$$;

create or replace function public.get_entity_shares(p_table text, p_id uuid)
returns table (
  principal_type principal_type,
  principal_id uuid,
  label text,
  role acl_role,
  can_interact boolean,
  can_moderate boolean,
  expires_at timestamptz,
  granted_at timestamptz
)
language plpgsql security definer
set search_path = '' as $$
begin
  if not private.has_access(p_table, p_id, 'admin') then
    raise exception 'You do not have permission to view sharing settings';
  end if;
  return query
  select perm.principal_type, perm.principal_id,
    case when perm.principal_type = 'user'
      then coalesce(profile.username, profile.display_name, 'User')
      else coalesce(group_row.name, 'Group') end,
    perm.role, perm.can_interact, perm.can_moderate,
    perm.expires_at, perm.created_at
  from public.permissions perm
  left join public.profiles profile
    on perm.principal_type = 'user' and profile.id = perm.principal_id
  left join public.groups group_row
    on perm.principal_type = 'group' and group_row.id = perm.principal_id
  where perm.entity_table = p_table
    and perm.entity_id = p_id
  order by perm.created_at;
end;
$$;

create or replace function public.get_shared_with_me()
returns table (
  entity_table text,
  entity_id uuid,
  title text,
  role acl_role,
  principal_type principal_type,
  principal_id uuid,
  expires_at timestamptz
)
language sql stable security definer
set search_path = '' as $$
  select p.entity_table, p.entity_id, e.title, p.role,
    p.principal_type, p.principal_id, p.expires_at
  from public.permissions p
  join lateral (
    select d.title from public.documents d
      where p.entity_table = 'documents' and d.id = p.entity_id and d.deleted_at is null
    union all
    select f.name from public.folders f
      where p.entity_table = 'folders' and f.id = p.entity_id and f.deleted_at is null
    union all
    select c.name from public.calendars c
      where p.entity_table = 'calendars' and c.id = p.entity_id and c.deleted_at is null
    union all
    select t.label from public.tags t
      where p.entity_table = 'tags' and t.id = p.entity_id and t.is_active
  ) e(title) on true
  where (p.expires_at is null or p.expires_at > now())
    and (
      (p.principal_type = 'user' and p.principal_id = auth.uid())
      or (
        p.principal_type = 'group'
        and exists (
          select 1 from public.group_members gm
          join public.groups g on g.id = gm.group_id
          where gm.group_id = p.principal_id and gm.profile_id = auth.uid()
            and g.deleted_at is null
        )
      )
    )
  order by title;
$$;

create or replace function public.create_share_link(
  p_table text,
  p_id uuid,
  p_token_hash text,
  p_access_code text default null,
  p_require_sign_in boolean default false,
  p_expires_at timestamptz default null
) returns uuid
language plpgsql security definer
set search_path = '' as $$
declare
  v_id uuid;
begin
  if p_table not in ('folders', 'documents', 'calendars', 'tags')
    or not private.has_access(p_table, p_id, 'admin') then
    raise exception 'You do not have permission to share this item';
  end if;
  if p_expires_at is not null and p_expires_at <= now() then
    raise exception 'Expiration must be in the future';
  end if;
  if p_access_code is not null and length(p_access_code) not between 8 and 128 then
    raise exception 'Access code must be between 8 and 128 characters';
  end if;
  insert into public.share_links (
    entity_table, entity_id, token_hash, access_code_hash,
    require_sign_in, expires_at, created_by
  ) values (
    p_table, p_id, p_token_hash,
    case when p_access_code is null then null
      else private.hash_share_access_code(p_access_code) end,
    p_require_sign_in, p_expires_at, auth.uid()
  ) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.revoke_share_link(p_link_id uuid)
returns void
language plpgsql security definer
set search_path = '' as $$
declare
  v_link public.share_links;
begin
  select * into v_link from public.share_links
  where id = p_link_id and revoked_at is null;
  if not found then return; end if;
  if not private.has_access(v_link.entity_table, v_link.entity_id, 'admin') then
    raise exception 'You do not have permission to revoke this link';
  end if;
  update public.share_links set revoked_at = now() where id = p_link_id;
end;
$$;

create or replace function public.get_share_links(p_table text, p_id uuid)
returns table (
  id uuid,
  expires_at timestamptz,
  has_access_code boolean,
  require_sign_in boolean,
  created_at timestamptz
)
language plpgsql security definer
set search_path = '' as $$
begin
  if not private.has_access(p_table, p_id, 'admin') then
    raise exception 'You do not have permission to view sharing settings';
  end if;
  return query
  select link.id, link.expires_at, link.access_code_hash is not null,
    link.require_sign_in, link.created_at
  from public.share_links link
  where link.entity_table = p_table
    and link.entity_id = p_id
    and link.revoked_at is null
    and (link.expires_at is null or link.expires_at > now())
  order by link.created_at desc;
end;
$$;

create or replace function public.resolve_share_link(
  p_token_hash text,
  p_access_code text default null
) returns jsonb
language plpgsql security definer
set search_path = '' as $$
declare
  v_link public.share_links;
  v_attempt public.share_link_attempts;
  v_content jsonb;
begin
  select * into v_link from public.share_links
  where token_hash = p_token_hash
    and revoked_at is null
    and (expires_at is null or expires_at > now());
  if not found then return jsonb_build_object('status', 'unavailable'); end if;
  if v_link.require_sign_in and auth.uid() is null then
    return jsonb_build_object('status', 'sign_in_required');
  end if;

  if v_link.access_code_hash is not null then
    select * into v_attempt from public.share_link_attempts
    where link_id = v_link.id;
    if found and v_attempt.window_started_at > now() - interval '10 minutes'
      and v_attempt.attempts >= 8 then
      return jsonb_build_object('status', 'rate_limited');
    end if;
    if p_access_code is null then
      return jsonb_build_object('status', 'code_required');
    end if;
    if not private.verify_share_access_code(p_access_code, v_link.access_code_hash) then
      insert into public.share_link_attempts as current_attempt (link_id, attempts)
      values (v_link.id, 1)
      on conflict (link_id) do update set
        attempts = case
            when current_attempt.window_started_at <= now() - interval '10 minutes'
            then 1
            else current_attempt.attempts + 1
        end,
        window_started_at = case
            when current_attempt.window_started_at <= now() - interval '10 minutes'
            then now()
            else current_attempt.window_started_at
        end;
      return jsonb_build_object('status', 'invalid_code');
    end if;
    delete from public.share_link_attempts where link_id = v_link.id;
  end if;

  if v_link.entity_table = 'documents' then
    select jsonb_build_object(
      'type', 'document', 'title', d.title, 'description', d.description,
      'items', coalesce((
        select jsonb_agg(jsonb_build_object('type', item.type, 'content', item.content)
                         order by item.order_key)
        from public.document_items item
        where item.document_id = d.id and item.deleted_at is null
      ), '[]'::jsonb)
    ) into v_content
    from public.documents d
    where d.id = v_link.entity_id and d.deleted_at is null;
  elsif v_link.entity_table = 'folders' then
    select jsonb_build_object(
      'type', 'folder', 'title', root.name,
      'folders', coalesce((
        with recursive descendants as (
          select f.id, f.name, f.parent_id, 0 as depth
          from public.folders f
          where f.id = root.id and f.deleted_at is null
          union all
          select child.id, child.name, child.parent_id, parent.depth + 1
          from public.folders child
          join descendants parent on child.parent_id = parent.id
          where child.deleted_at is null
            and child.inherit_permissions
            and parent.depth < 15
        )
        select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'depth', depth))
        from descendants
      ), '[]'::jsonb),
      'documents', coalesce((
        with recursive descendants as (
          select f.id, 0 as depth from public.folders f
          where f.id = root.id and f.deleted_at is null
          union all
          select child.id, parent.depth + 1
          from public.folders child
          join descendants parent on child.parent_id = parent.id
          where child.deleted_at is null
            and child.inherit_permissions
            and parent.depth < 15
        )
        select jsonb_agg(jsonb_build_object(
          'title', d.title, 'description', d.description, 'items', (
            select coalesce(jsonb_agg(jsonb_build_object('type', item.type, 'content', item.content)
                                      order by item.order_key), '[]'::jsonb)
            from public.document_items item
            where item.document_id = d.id and item.deleted_at is null
          )
        ))
        from descendants
        join public.documents d on d.folder_id = descendants.id and d.deleted_at is null
        where d.inherit_permissions
      ), '[]'::jsonb)
    ) into v_content
    from public.folders root
    where root.id = v_link.entity_id and root.deleted_at is null;
  elsif v_link.entity_table = 'calendars' then
    select jsonb_build_object(
      'type', 'calendar', 'title', c.name, 'description', c.description,
      'events', coalesce((
        select jsonb_agg(jsonb_build_object(
          'title', event.title, 'description', event.description,
          'location', event.location, 'starts_at', event.starts_at,
          'ends_at', event.ends_at, 'is_all_day', event.is_all_day
        ) order by event.starts_at)
        from public.calendar_events event
        where event.calendar_id = c.id
          and event.deleted_at is null and event.status <> 'cancelled'
      ), '[]'::jsonb)
    ) into v_content
    from public.calendars c
    where c.id = v_link.entity_id and c.deleted_at is null;
  else
    select jsonb_build_object(
      'type', 'tag', 'title', t.label, 'description', t.description,
      'category', t.category, 'color', t.color
    ) into v_content
    from public.tags t
    where t.id = v_link.entity_id and t.is_active;
  end if;

  if v_content is null then return jsonb_build_object('status', 'unavailable'); end if;
  return jsonb_build_object('status', 'ok', 'content', v_content);
end;
$$;

create or replace function private.tag_can_apply(p_tag_id uuid)
returns boolean
language sql stable security definer
set search_path = '' as $$
  select coalesce((
    select case t.scope
      when 'global' then true
      when 'local' then private.tag_visible(t.scope, t.created_by, t.visibility,
                                            t.scope_entity_kind, t.scope_entity_id)
      else t.created_by = auth.uid()
        or private.has_access('tags', t.id, 'editor')
    end
    from public.tags t
    where t.id = p_tag_id and t.is_active
  ), false);
$$;

create or replace function private.entity_table_for_kind(p_kind text)
returns text language sql immutable as $$
  select case p_kind
    when 'document' then 'documents'
    when 'folder' then 'folders'
    when 'calendar' then 'calendars'
    when 'tag' then 'tags'
    when 'section' then 'sections'
    when 'document_item' then 'document_items'
    when 'calendar_event' then 'calendar_events'
    else null
  end;
$$;

create or replace function private.guard_shared_tag_update()
returns trigger
language plpgsql
set search_path = '' as $$
begin
  if new.created_by is distinct from old.created_by then
    raise exception 'Tag ownership cannot be changed here';
  end if;
  if old.created_by is distinct from auth.uid()
    and not private.has_access('tags', old.id, 'admin')
    and (
      new.scope is distinct from old.scope
      or new.scope_entity_id is distinct from old.scope_entity_id
      or new.scope_entity_kind is distinct from old.scope_entity_kind
      or new.visibility is distinct from old.visibility
    ) then
    raise exception 'Only the tag owner or a sharing administrator can change tag scope';
  end if;
  return new;
end;
$$;

create trigger trg_guard_shared_tag_update
  before update on public.tags
  for each row execute function private.guard_shared_tag_update();

drop policy if exists tags_select on public.tags;
create policy tags_select on public.tags
  for select using (
    (is_active or created_by = auth.uid())
    and (
      private.tag_visible(scope, created_by, visibility, scope_entity_kind, scope_entity_id)
      or private.has_access('tags', id, 'viewer')
    )
  );

drop policy if exists tags_update on public.tags;
create policy tags_update on public.tags
  for update using (
    is_platform = false
    and (created_by = auth.uid() or private.has_access('tags', id, 'editor'))
  )
  with check (
    is_platform = false
    and (created_by = auth.uid() or private.has_access('tags', id, 'editor'))
    and (scope <> 'local'
      or private.can_access_entity(scope_entity_kind, scope_entity_id, 'viewer'))
  );

drop policy if exists tags_delete on public.tags;
create policy tags_delete on public.tags
  for delete using (
    is_platform = false
    and (created_by = auth.uid() or private.has_access('tags', id, 'admin'))
  );

drop policy if exists tag_synonyms_insert on public.tag_synonyms;
create policy tag_synonyms_insert on public.tag_synonyms
  for insert with check (
    created_by = auth.uid()
    and private.has_access('tags', tag_id, 'editor')
  );

drop policy if exists tag_synonyms_delete on public.tag_synonyms;
create policy tag_synonyms_delete on public.tag_synonyms
  for delete using (
    private.has_access('tags', tag_id, 'editor')
  );

drop policy if exists tag_relationships_insert on public.tag_relationships;
create policy tag_relationships_insert on public.tag_relationships
  for insert with check (
    created_by = auth.uid()
    and private.has_access('tags', from_tag_id, 'editor')
    and private.has_access('tags', to_tag_id, 'viewer')
  );

drop policy if exists tag_relationships_delete on public.tag_relationships;
create policy tag_relationships_delete on public.tag_relationships
  for delete using (
    private.has_access('tags', from_tag_id, 'editor')
  );

drop policy if exists likes_insert on public.likes;
create policy likes_insert on public.likes
  for insert with check (
    profile_id = auth.uid()
    and private.validate_reaction(reaction, auth.uid())
    and (
      private.entity_table_for_kind(entity_kind) is null
      or private.can_interact(private.entity_table_for_kind(entity_kind), entity_id, auth.uid())
    )
  );

drop policy if exists likes_update on public.likes;
create policy likes_update on public.likes
  for update using (profile_id = auth.uid())
  with check (
    private.validate_reaction(reaction, auth.uid())
    and (
      private.entity_table_for_kind(entity_kind) is null
      or private.can_interact(private.entity_table_for_kind(entity_kind), entity_id, auth.uid())
    )
  );

drop policy if exists likes_delete on public.likes;
create policy likes_delete on public.likes
  for delete using (
    profile_id = auth.uid()
    or private.can_moderate(private.entity_table_for_kind(entity_kind), entity_id, auth.uid())
  );

create or replace function public.get_collaborators(
  p_table text,
  p_id uuid
) returns table (
  profile_id uuid,
  username text,
  display_name text,
  avatar_url text,
  role acl_role,
  expires_at timestamptz,
  granted_by uuid,
  granted_at timestamptz
)
language sql security definer
set search_path = '' as $$
  select profile.id, profile.username, profile.display_name, profile.avatar_url,
    perm.role, perm.expires_at, perm.granted_by, perm.created_at
  from public.permissions perm
  join public.profiles profile on profile.id = perm.principal_id
  where perm.entity_table = p_table
    and perm.entity_id = p_id
    and perm.principal_type = 'user'
    and (perm.expires_at is null or perm.expires_at > now())
    and private.has_access(p_table, p_id, 'admin')
  order by perm.created_at;
$$;

revoke insert, update, delete on public.permissions from authenticated;
revoke all on function public.share_entity_capability(text, uuid, principal_type, uuid, acl_role, boolean, boolean, timestamptz)
  from public, anon;
revoke all on function public.revoke_entity_access(text, uuid, principal_type, uuid)
  from public, anon;
revoke all on function public.get_entity_shares(text, uuid)
  from public, anon;
revoke all on function public.get_shared_with_me()
  from public, anon;
revoke all on function public.get_entity_inheritance(text, uuid)
  from public, anon;
revoke all on function public.can_manage_entity(text, uuid)
  from public, anon;
revoke all on function public.get_manageable_entity_ids(text)
  from public, anon;
revoke all on function public.get_editable_entity_ids(text)
  from public, anon;
revoke all on function public.set_entity_inheritance(text, uuid, boolean)
  from public, anon;
revoke all on function public.create_share_link(text, uuid, text, text, boolean, timestamptz)
  from public, anon;
revoke all on function public.revoke_share_link(uuid)
  from public, anon;
revoke all on function public.get_share_links(text, uuid)
  from public, anon;
revoke all on function public.resolve_share_link(text, text)
  from public;
revoke all on function public.get_collaborators(text, uuid)
  from public, anon;
revoke all on function public.share_entity(text, uuid, uuid, acl_role, timestamptz)
  from public, anon;
revoke all on function public.revoke_access(text, uuid, uuid)
  from public, anon;

grant execute on function public.share_entity_capability(text, uuid, principal_type, uuid, acl_role, boolean, boolean, timestamptz)
  to authenticated;
grant execute on function public.revoke_entity_access(text, uuid, principal_type, uuid)
  to authenticated;
grant execute on function public.get_entity_shares(text, uuid)
  to authenticated;
grant execute on function public.get_shared_with_me()
  to authenticated;
grant execute on function public.get_entity_inheritance(text, uuid)
  to authenticated;
grant execute on function public.can_manage_entity(text, uuid)
  to authenticated;
grant execute on function public.get_manageable_entity_ids(text)
  to authenticated;
grant execute on function public.get_editable_entity_ids(text)
  to authenticated;
grant execute on function public.set_entity_inheritance(text, uuid, boolean)
  to authenticated;
grant execute on function public.create_share_link(text, uuid, text, text, boolean, timestamptz)
  to authenticated;
grant execute on function public.revoke_share_link(uuid)
  to authenticated;
grant execute on function public.get_share_links(text, uuid)
  to authenticated;
grant execute on function public.resolve_share_link(text, text)
  to anon, authenticated;
grant execute on function private.entity_table_for_kind(text)
  to authenticated;
grant execute on function private.can_interact(text, uuid, uuid)
  to authenticated;
grant execute on function private.can_moderate(text, uuid, uuid)
  to authenticated;
grant execute on function public.get_collaborators(text, uuid)
  to authenticated;
grant execute on function public.share_entity(text, uuid, uuid, acl_role, timestamptz)
  to authenticated;
grant execute on function public.revoke_access(text, uuid, uuid)
  to authenticated;
