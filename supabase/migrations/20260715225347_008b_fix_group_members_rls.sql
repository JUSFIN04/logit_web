-- ============================================================
-- FIX: group_members RLS infinite recursion
-- The original select policy queried group_members inside
-- a group_members policy, causing infinite recursion.
-- Fix: check group visibility and ownership via the groups
-- table instead of re-entering group_members.
-- ============================================================

-- drop all group_members policies and rewrite them
drop policy if exists group_members_select on public.group_members;
drop policy if exists group_members_insert on public.group_members;
drop policy if exists group_members_update on public.group_members;
drop policy if exists group_members_delete on public.group_members;


-- SELECT: you can see your own membership row always.
-- For other members, check group visibility via groups table
-- (no recursion — groups table policy does not touch group_members).
create policy group_members_select on public.group_members
  for select using (
    -- always see your own row
    profile_id = auth.uid()
    -- see other members if the group is public/unlisted
    or exists (
      select 1 from public.groups g
      where g.id         = group_id
        and g.deleted_at is null
        and g.visibility in ('public','unlisted')
    )
    -- see other members if you own the group
    or exists (
      select 1 from public.groups g
      where g.id         = group_id
        and g.deleted_at is null
        and g.owner_id   = auth.uid()
    )
  );


-- INSERT: allow the owner trigger (security definer, bypasses RLS),
-- open group self-join, or admin adding someone.
-- Admin check: look up YOUR OWN row directly with a specific
-- profile_id filter to avoid recursion.
create policy group_members_insert on public.group_members
  for insert with check (
    -- self-join on open group
    (
      profile_id = auth.uid()
      and exists (
        select 1 from public.groups g
        where g.id          = group_id
          and g.join_policy = 'open'
          and g.deleted_at  is null
      )
    )
    -- owner of the group adds someone
    or exists (
      select 1 from public.groups g
      where g.id       = group_id
        and g.owner_id = auth.uid()
    )
    -- existing admin adds someone
    -- query own row only (profile_id = auth.uid()) — no recursion
    or exists (
      select 1 from public.group_members gm
      where gm.group_id   = group_id
        and gm.profile_id = auth.uid()
        and gm.role in ('owner','admin')
    )
  );


-- UPDATE: only owner or admin can change roles.
-- Same pattern: filter to own row to avoid recursion.
create policy group_members_update on public.group_members
  for update using (
    exists (
      select 1 from public.groups g
      where g.id       = group_id
        and g.owner_id = auth.uid()
    )
    or exists (
      select 1 from public.group_members gm
      where gm.group_id   = group_id
        and gm.profile_id = auth.uid()
        and gm.role in ('owner','admin')
    )
  );


-- DELETE: leave yourself, or owner/admin removes someone.
create policy group_members_delete on public.group_members
  for delete using (
    -- leave yourself
    profile_id = auth.uid()
    -- owner removes someone
    or exists (
      select 1 from public.groups g
      where g.id       = group_id
        and g.owner_id = auth.uid()
    )
    -- admin removes someone
    or exists (
      select 1 from public.group_members gm
      where gm.group_id   = group_id
        and gm.profile_id = auth.uid()
        and gm.role in ('owner','admin')
    )
  );