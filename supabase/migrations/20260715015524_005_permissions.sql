-- ============================================================
-- PERMISSIONS TABLE
-- ============================================================
create table public.permissions (
  id uuid primary key default gen_random_uuid(),
  entity_table text not null
    check (entity_table in ('folders','documents','calendars')),
  entity_id uuid not null,
  principal_type principal_type not null,
  principal_id uuid not null,
  role acl_role not null,
  expires_at timestamptz,
  granted_by uuid references public.profiles(id),
  grant_reason text,
  created_at timestamptz not null default now(),
  unique (entity_table, entity_id, principal_type, principal_id)
);

create index idx_permissions_entity
  on public.permissions (entity_table, entity_id);
create index idx_permissions_principal
  on public.permissions (principal_type, principal_id);
create index idx_permissions_expiring
  on public.permissions (expires_at)
  where expires_at is not null;

alter table public.permissions enable row level security;


-- ============================================================
-- ROLE RANK
-- ============================================================
create or replace function private.role_rank(r acl_role)
returns int language sql immutable as $$
  select case r
    when 'owner'  then 4
    when 'admin'  then 3
    when 'editor' then 2
    when 'viewer' then 1
  end;
$$;


-- ============================================================
-- CORE ACL CHECK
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
    and v_visibility in ('public', 'unlisted')
  then return true; end if;

  if exists (
    select 1 from public.permissions
    where entity_table   = p_table
      and entity_id      = p_id
      and principal_type = 'user'
      and principal_id   = p_uid
      and private.role_rank(role) >= private.role_rank(p_role)
      and (expires_at is null or expires_at > now())
  ) then return true; end if;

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
-- PUBLIC DISPATCHER
-- ============================================================
create or replace function private.has_access(
  p_table text,
  p_id    uuid,
  p_role  acl_role
) returns boolean language plpgsql security definer
set search_path = '' as $$
declare
  v_uid       uuid := auth.uid();
  v_parent_id uuid;
begin
  if v_uid is null then return false; end if;

  case p_table
    when 'folders', 'documents', 'calendars' then
      return private._acl_check(p_table, p_id, p_role, v_uid);

    when 'sections' then
      select document_id into v_parent_id
      from public.sections where id = p_id;
      if v_parent_id is null then return false; end if;
      return private._acl_check('documents', v_parent_id, p_role, v_uid);

    when 'document_items' then
      select document_id into v_parent_id
      from public.document_items where id = p_id;
      if v_parent_id is null then return false; end if;
      return private._acl_check('documents', v_parent_id, p_role, v_uid);

    else
      return false;
  end case;
end;
$$;


-- ============================================================
-- REPLACE TEMPORARY RLS ON FOLDERS (from migration 003)
-- ============================================================
drop policy if exists folders_select_simple on public.folders;
drop policy if exists folders_update_simple on public.folders;

create policy folders_select on public.folders
  for select using (
    private.has_access('folders', id, 'viewer')
  );

create policy folders_update on public.folders
  for update using (
    private.has_access('folders', id, 'editor')
  );


-- ============================================================
-- REPLACE TEMPORARY RLS ON DOCUMENTS (from migration 004)
-- ============================================================
drop policy if exists documents_select_simple on public.documents;
drop policy if exists documents_update_simple on public.documents;

create policy documents_select on public.documents
  for select using (
    private.has_access('documents', id, 'viewer')
  );

create policy documents_update on public.documents
  for update using (
    private.has_access('documents', id, 'editor')
  );

drop policy if exists sections_select on public.sections;
drop policy if exists sections_update on public.sections;

create policy sections_select on public.sections
  for select using (
    private.has_access('sections', id, 'viewer')
  );

create policy sections_update on public.sections
  for update using (
    private.has_access('sections', id, 'editor')
  );

drop policy if exists items_select on public.document_items;
drop policy if exists items_update on public.document_items;

create policy items_select on public.document_items
  for select using (
    private.has_access('document_items', id, 'viewer')
  );

create policy items_update on public.document_items
  for update using (
    private.has_access('document_items', id, 'editor')
  );


-- ============================================================
-- PERMISSIONS RLS
-- ============================================================
create policy permissions_select on public.permissions
  for select using (
    private.has_access(entity_table, entity_id, 'viewer')
  );

create policy permissions_insert on public.permissions
  for insert with check (
    private.has_access(entity_table, entity_id, 'admin')
  );

create policy permissions_update on public.permissions
  for update using (
    private.has_access(entity_table, entity_id, 'admin')
  );

create policy permissions_delete on public.permissions
  for delete using (
    private.has_access(entity_table, entity_id, 'admin')
  );


-- ============================================================
-- RLS HARDENING for lookup/config tables (001 tables)
-- Done here because 001 ran before we had the hardening pattern
-- ============================================================
alter table public.entity_kinds enable row level security;
create policy entity_kinds_read on public.entity_kinds
  for select using (true);

alter table public.system_settings enable row level security;
create policy system_settings_read on public.system_settings
  for select using (true);

alter table public.feature_flags enable row level security;
create policy feature_flags_read on public.feature_flags
  for select using (true);

alter table public.feature_flag_members enable row level security;
create policy feature_flag_members_read_own on public.feature_flag_members
  for select using (profile_id = auth.uid());


-- ============================================================
-- SHARE HELPERS
-- ============================================================
create or replace function public.share_entity(
  p_table      text,
  p_id         uuid,
  p_user_id    uuid,
  p_role       acl_role,
  p_expires_at timestamptz default null
) returns public.permissions language plpgsql security definer
set search_path = '' as $$
declare
  v_result public.permissions;
begin
  if not private.has_access(p_table, p_id, 'admin') then
    raise exception 'You do not have permission to share this item';
  end if;

  if p_user_id = auth.uid() then
    raise exception 'You cannot share an item with yourself';
  end if;

  if p_role = 'owner' then
    raise exception 'Cannot grant owner role via share';
  end if;

  insert into public.permissions (
    entity_table, entity_id, principal_type,
    principal_id, role, expires_at, granted_by
  )
  values (
    p_table, p_id, 'user',
    p_user_id, p_role, p_expires_at, auth.uid()
  )
  on conflict (entity_table, entity_id, principal_type, principal_id)
  do update set
    role       = excluded.role,
    expires_at = excluded.expires_at,
    granted_by = excluded.granted_by
  returning * into v_result;

  return v_result;
end;
$$;

create or replace function public.revoke_access(
  p_table   text,
  p_id      uuid,
  p_user_id uuid
) returns void language plpgsql security definer
set search_path = '' as $$
begin
  if not private.has_access(p_table, p_id, 'admin') then
    raise exception 'You do not have permission to revoke access';
  end if;

  delete from public.permissions
  where entity_table   = p_table
    and entity_id      = p_id
    and principal_type = 'user'
    and principal_id   = p_user_id;
end;
$$;

create or replace function public.get_collaborators(
  p_table text,
  p_id    uuid
) returns table (
  profile_id   uuid,
  username     text,
  display_name text,
  avatar_url   text,
  role         acl_role,
  expires_at   timestamptz,
  granted_by   uuid,
  granted_at   timestamptz
) language sql security definer
set search_path = '' as $$
  select
    p.id,
    p.username,
    p.display_name,
    p.avatar_url,
    pm.role,
    pm.expires_at,
    pm.granted_by,
    pm.created_at
  from public.permissions pm
  join public.profiles p on p.id = pm.principal_id
  where pm.entity_table   = p_table
    and pm.entity_id      = p_id
    and pm.principal_type = 'user'
    and (pm.expires_at is null or pm.expires_at > now())
  order by pm.created_at;
$$;


-- ============================================================
-- GRANTS: every table and function created up to this point
-- ============================================================
grant usage on schema public to anon, authenticated;

-- 001 tables
grant select on public.entity_kinds to anon, authenticated;
grant select on public.system_settings to anon, authenticated;
grant select on public.feature_flags to anon, authenticated;
grant select on public.feature_flag_members to authenticated;

-- 002 tables
grant select on public.entities to anon, authenticated;
grant select on public.profiles to anon, authenticated;
grant insert, update on public.profiles to authenticated;

-- 003 tables
grant select on public.folders to anon, authenticated;
grant insert, update, delete on public.folders to authenticated;

-- 004 tables
grant select on public.documents to anon, authenticated;
grant insert, update, delete on public.documents to authenticated;

grant select on public.sections to anon, authenticated;
grant insert, update, delete on public.sections to authenticated;

grant select on public.document_items to anon, authenticated;
grant insert, update, delete on public.document_items to authenticated;

grant select on public.entity_files to anon, authenticated;
grant insert, update, delete on public.entity_files to authenticated;

grant select on public.entity_revisions to anon, authenticated;
grant insert on public.entity_revisions to authenticated;

-- 005 tables
grant select on public.permissions to anon, authenticated;
grant insert, update, delete on public.permissions to authenticated;

-- functions
grant execute on function public.feature_enabled(text, uuid)
  to anon, authenticated;
grant execute on function public.get_folder_tree(uuid)
  to anon, authenticated;
grant execute on function public.current_profile()
  to authenticated;
grant execute on function public.share_entity(text, uuid, uuid, acl_role, timestamptz)
  to authenticated;
grant execute on function public.revoke_access(text, uuid, uuid)
  to authenticated;
grant execute on function public.get_collaborators(text, uuid)
  to authenticated;
grant execute on function private.has_access(text, uuid, acl_role)
  to authenticated;