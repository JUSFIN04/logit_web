-- ============================================================
-- FIX: groups/group_members RLS recursion and admin checks
--
-- Root issue:
-- - groups_select queried group_members
-- - group_members_select queried groups
-- This creates a policy evaluation cycle.
--
-- This migration introduces SECURITY DEFINER helpers with
-- row_security=off, then rewrites policies to call helpers.
-- ============================================================

create or replace function private.is_group_member(
  p_group_id uuid,
  p_profile_id uuid default null
) returns bool language sql security definer
set search_path = ''
set row_security = off
as $$
  select exists (
    select 1
    from public.group_members gm
    where gm.group_id = p_group_id
      and gm.profile_id = coalesce(p_profile_id, auth.uid())
  );
$$;

create or replace function private.is_group_owner(
  p_group_id uuid,
  p_profile_id uuid default null
) returns bool language sql security definer
set search_path = ''
set row_security = off
as $$
  select exists (
    select 1
    from public.groups g
    where g.id = p_group_id
      and g.owner_id = coalesce(p_profile_id, auth.uid())
      and g.deleted_at is null
  );
$$;

create or replace function private.is_group_public_or_unlisted(
  p_group_id uuid
) returns bool language sql security definer
set search_path = ''
set row_security = off
as $$
  select exists (
    select 1
    from public.groups g
    where g.id = p_group_id
      and g.deleted_at is null
      and g.visibility in ('public', 'unlisted')
  );
$$;

create or replace function private.is_group_open(
  p_group_id uuid
) returns bool language sql security definer
set search_path = ''
set row_security = off
as $$
  select exists (
    select 1
    from public.groups g
    where g.id = p_group_id
      and g.deleted_at is null
      and g.join_policy = 'open'
  );
$$;

create or replace function private.is_group_admin(
  p_group_id uuid,
  p_profile_id uuid default null
) returns bool language sql security definer
set search_path = ''
set row_security = off
as $$
  select exists (
    select 1
    from public.group_members gm
    where gm.group_id = p_group_id
      and gm.profile_id = coalesce(p_profile_id, auth.uid())
      and gm.role in ('owner', 'admin')
  );
$$;

-- Rebuild groups policies using helper functions.
drop policy if exists groups_select on public.groups;
drop policy if exists groups_update on public.groups;

create policy groups_select on public.groups
  for select using (
    deleted_at is null
    and (
      visibility in ('public', 'unlisted')
      or owner_id = auth.uid()
      or private.is_group_member(id, auth.uid())
    )
  );

create policy groups_update on public.groups
  for update using (
    owner_id = auth.uid()
    or private.is_group_admin(id, auth.uid())
  );

-- Rebuild group_members policies to avoid direct cross-table policy recursion.
drop policy if exists group_members_select on public.group_members;
drop policy if exists group_members_insert on public.group_members;
drop policy if exists group_members_update on public.group_members;
drop policy if exists group_members_delete on public.group_members;

create policy group_members_select on public.group_members
  for select using (
    profile_id = auth.uid()
    or private.is_group_public_or_unlisted(group_id)
    or private.is_group_owner(group_id, auth.uid())
    or private.is_group_member(group_id, auth.uid())
  );

create policy group_members_insert on public.group_members
  for insert with check (
    (profile_id = auth.uid() and private.is_group_open(group_id))
    or private.is_group_owner(group_id, auth.uid())
    or private.is_group_admin(group_id, auth.uid())
  );

create policy group_members_update on public.group_members
  for update using (
    private.is_group_owner(group_id, auth.uid())
    or private.is_group_admin(group_id, auth.uid())
  );

create policy group_members_delete on public.group_members
  for delete using (
    profile_id = auth.uid()
    or private.is_group_owner(group_id, auth.uid())
    or private.is_group_admin(group_id, auth.uid())
  );

-- Keep function privileges explicit for authenticated role.
grant execute on function private.is_group_member(uuid, uuid)
  to authenticated;
grant execute on function private.is_group_owner(uuid, uuid)
  to authenticated;
grant execute on function private.is_group_public_or_unlisted(uuid)
  to authenticated;
grant execute on function private.is_group_open(uuid)
  to authenticated;
grant execute on function private.is_group_admin(uuid, uuid)
  to authenticated;
