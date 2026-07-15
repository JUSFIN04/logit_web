-- ============================================================
-- GROUPS
-- Groups are entities so they can receive permissions,
-- be followed, cited, and appear in search
-- ============================================================
create table public.groups (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) > 0),
  description text,
  slug        text unique not null,
  owner_id    uuid not null references public.profiles(id) on delete cascade,
  visibility  visibility_level not null default 'public',
  join_policy text not null default 'open'
    check (join_policy in ('open','request','invite_only','closed')),
  avatar_url  text,
  banner_url  text,
  -- soft delete
  deleted_at  timestamptz,
  deleted_by  uuid references public.profiles(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger trg_groups_updated_at
  before update on public.groups
  for each row execute function private.set_updated_at();

create index idx_groups_owner
  on public.groups (owner_id)
  where deleted_at is null;
create index idx_groups_visibility
  on public.groups (visibility)
  where deleted_at is null;
create index idx_groups_slug
  on public.groups (slug);


-- ============================================================
-- ENTITY TRIGGER for groups
-- ============================================================
create or replace function private.entity_insert_group()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if new.id is null then
    insert into public.entities (id, kind)
    values (gen_random_uuid(), 'group')
    returning id into new.id;
  else
    insert into public.entities (id, kind)
    values (new.id, 'group');
  end if;
  return new;
end;
$$;

create trigger trg_entity_insert_group
  before insert on public.groups
  for each row execute function private.entity_insert_group();


-- ============================================================
-- GROUP MEMBERS
-- Roles: owner > admin > member
-- owner is always in this table too — single source of truth
-- ============================================================
create table public.group_members (
  group_id   uuid not null references public.groups(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role       group_role not null default 'member',
  joined_at  timestamptz not null default now(),
  invited_by uuid references public.profiles(id),
  primary key (group_id, profile_id)
);

create index idx_group_members_profile
  on public.group_members (profile_id, role);
create index idx_group_members_group
  on public.group_members (group_id, role);


-- ============================================================
-- AUTO-INSERT OWNER INTO group_members ON GROUP CREATE
-- ============================================================
create or replace function private.add_group_owner_as_member()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  insert into public.group_members (group_id, profile_id, role)
  values (new.id, new.owner_id, 'owner');
  return new;
end;
$$;

create trigger trg_add_group_owner
  after insert on public.groups
  for each row execute function private.add_group_owner_as_member();


-- ============================================================
-- COMMUNITY ROLES
-- Authority granted separately from trust_level
-- trust_level is earned; community_roles are granted
-- ============================================================
create table public.community_roles (
  id              uuid primary key default gen_random_uuid(),
  profile_id      uuid not null references public.profiles(id) on delete cascade,
  role            text not null check (role in (
    'moderator',
    'rule_curator',
    'example_reviewer',
    'flag_reviewer',
    'content_reviewer'
  )),
  scope           text not null default 'global'
    check (scope in ('global','group')),
  scope_entity_id uuid references public.entities(id) on delete cascade,
  granted_by      uuid references public.profiles(id),
  granted_at      timestamptz not null default now(),
  expires_at      timestamptz,
  is_active       bool not null default true,
  unique (profile_id, role, scope, scope_entity_id)
);

create index idx_community_roles_profile
  on public.community_roles (profile_id, is_active)
  where is_active = true;
create index idx_community_roles_scope
  on public.community_roles (scope_entity_id)
  where scope_entity_id is not null;


-- ============================================================
-- RLS FOR GROUPS AND MEMBERS
-- ============================================================
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.community_roles enable row level security;

-- groups: public/unlisted visible to all, private only to members
create policy groups_select on public.groups
  for select using (
    deleted_at is null
    and (
      visibility in ('public','unlisted')
      or owner_id = auth.uid()
      or exists (
        select 1 from public.group_members gm
        where gm.group_id   = id
          and gm.profile_id = auth.uid()
      )
    )
  );

create policy groups_insert on public.groups
  for insert with check (owner_id = auth.uid());

create policy groups_update on public.groups
  for update using (
    owner_id = auth.uid()
    or exists (
      select 1 from public.group_members gm
      where gm.group_id   = id
        and gm.profile_id = auth.uid()
        and gm.role in ('owner','admin')
    )
  );

create policy groups_delete on public.groups
  for delete using (owner_id = auth.uid());

-- group members: members can see each other
create policy group_members_select on public.group_members
  for select using (
    profile_id = auth.uid()
    or exists (
      select 1 from public.group_members gm
      where gm.group_id   = group_id
        and gm.profile_id = auth.uid()
    )
  );

-- joining: open groups anyone can join,
-- others require invite or request flow (built later)
create policy group_members_insert on public.group_members
  for insert with check (
    -- owner being added by the group creation trigger
    profile_id = auth.uid()
    -- or group is open (anyone can join themselves)
    or exists (
      select 1 from public.groups g
      where g.id          = group_id
        and g.join_policy = 'open'
        and g.deleted_at  is null
    )
    -- or an admin/owner is adding someone
    or exists (
      select 1 from public.group_members gm
      where gm.group_id   = group_id
        and gm.profile_id = auth.uid()
        and gm.role in ('owner','admin')
    )
  );

create policy group_members_update on public.group_members
  for update using (
    exists (
      select 1 from public.group_members gm
      where gm.group_id   = group_id
        and gm.profile_id = auth.uid()
        and gm.role in ('owner','admin')
    )
  );

create policy group_members_delete on public.group_members
  for delete using (
    -- leave yourself
    profile_id = auth.uid()
    -- or admin/owner removes someone
    or exists (
      select 1 from public.group_members gm
      where gm.group_id   = group_id
        and gm.profile_id = auth.uid()
        and gm.role in ('owner','admin')
    )
  );

-- community roles: readable by anyone, writable by platform only
create policy community_roles_select on public.community_roles
  for select using (true);

create policy community_roles_insert on public.community_roles
  for insert with check (
    exists (
      select 1 from public.community_roles cr
      where cr.profile_id = auth.uid()
        and cr.role       = 'moderator'
        and cr.scope      = 'global'
        and cr.is_active  = true
        and (cr.expires_at is null or cr.expires_at > now())
    )
  );


-- ============================================================
-- WIRE GROUP PRINCIPALS INTO _acl_check
-- When a permission row has principal_type = 'group',
-- check if the requesting user is a member of that group
-- ============================================================
create or replace function private._acl_check(
  p_table text,
  p_id    uuid,
  p_role  acl_role,
  p_uid   uuid
) returns boolean language plpgsql security definer
set search_path = '' as $$
declare
  v_owner      uuid;
  v_visibility public.visibility_level;
  v_has_acl    bool;
  v_parent_id  uuid;
begin
  execute format(
    'select owner_id, visibility
     from public.%I
     where id = $1 and deleted_at is null',
    p_table
  ) into v_owner, v_visibility using p_id;

  if v_owner is null then return false; end if;
  if v_owner = p_uid then return true; end if;
  if private.role_rank(p_role) = 4 then return false; end if;

  if p_role = 'viewer'
    and v_visibility in ('public','unlisted')
  then return true; end if;

  -- direct user grant
  if exists (
    select 1 from public.permissions
    where entity_table   = p_table
      and entity_id      = p_id
      and principal_type = 'user'
      and principal_id   = p_uid
      and private.role_rank(role) >= private.role_rank(p_role)
      and (expires_at is null or expires_at > now())
  ) then return true; end if;

  -- group grant: user is a member of a group that has access
  if exists (
    select 1
    from public.permissions perm
    join public.group_members gm
      on gm.group_id   = perm.principal_id
     and gm.profile_id = p_uid
    where perm.entity_table   = p_table
      and perm.entity_id      = p_id
      and perm.principal_type = 'group'
      and private.role_rank(perm.role) >= private.role_rank(p_role)
      and (perm.expires_at is null or perm.expires_at > now())
  ) then return true; end if;

  -- inheritance: only when entity has no explicit ACL rows
  select exists (
    select 1 from public.permissions
    where entity_table = p_table
      and entity_id    = p_id
  ) into v_has_acl;

  if not v_has_acl then
    if p_table = 'documents' then
      select folder_id into v_parent_id
      from public.documents
      where id = p_id and deleted_at is null;
      if v_parent_id is not null then
        return private._acl_check('folders', v_parent_id, p_role, p_uid);
      end if;

    elsif p_table = 'folders' then
      select parent_id into v_parent_id
      from public.folders
      where id = p_id and deleted_at is null;
      if v_parent_id is not null then
        return private._acl_check('folders', v_parent_id, p_role, p_uid);
      end if;
    end if;
  end if;

  return false;
end;
$$;


-- ============================================================
-- GROUP SEARCH TRIGGER
-- ============================================================
create or replace function private.sync_group_search()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if TG_OP = 'UPDATE' and new.deleted_at is not null then
    delete from public.search_index where entity_id = new.id;
    return new;
  end if;

  if TG_OP = 'DELETE' then
    delete from public.search_index where entity_id = old.id;
    return old;
  end if;

  insert into public.search_index
    (entity_id, entity_kind, owner_id, title, body, visibility)
  values (
    new.id, 'group', new.owner_id,
    new.name, new.description, new.visibility
  )
  on conflict (entity_id) do update set
    title      = excluded.title,
    body       = excluded.body,
    owner_id   = excluded.owner_id,
    visibility = excluded.visibility,
    updated_at = now();

  return new;
end;
$$;

create trigger trg_sync_group_search
  after insert or update or delete on public.groups
  for each row execute function private.sync_group_search();


-- ============================================================
-- HELPERS
-- ============================================================
create or replace function public.is_group_member(
  p_group_id   uuid,
  p_profile_id uuid default null
) returns bool language sql security definer
set search_path = '' as $$
  select exists (
    select 1 from public.group_members
    where group_id   = p_group_id
      and profile_id = coalesce(p_profile_id, auth.uid())
  );
$$;

create or replace function public.get_group_role(
  p_group_id   uuid,
  p_profile_id uuid default null
) returns group_role language sql security definer
set search_path = '' as $$
  select role from public.group_members
  where group_id   = p_group_id
    and profile_id = coalesce(p_profile_id, auth.uid());
$$;


-- ============================================================
-- GRANTS
-- ============================================================
grant usage on schema public to anon, authenticated;

grant select on public.groups to anon, authenticated;
grant insert, update, delete on public.groups to authenticated;

grant select on public.group_members to authenticated;
grant insert, update, delete on public.group_members to authenticated;

grant select on public.community_roles to authenticated;
grant insert on public.community_roles to authenticated;

grant execute on function public.is_group_member(uuid, uuid)
  to authenticated;
grant execute on function public.get_group_role(uuid, uuid)
  to authenticated;