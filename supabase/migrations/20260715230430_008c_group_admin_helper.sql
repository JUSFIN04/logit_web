create or replace function private.is_group_admin(p_group_id uuid)
returns bool language sql security definer
set search_path = '' as $$
  select exists (
    select 1 from public.group_members
    where group_id   = p_group_id
      and profile_id = auth.uid()
      and role in ('owner','admin')
  );
$$;

-- update the insert and update policies to use it
drop policy if exists group_members_insert on public.group_members;
drop policy if exists group_members_update on public.group_members;

create policy group_members_insert on public.group_members
  for insert with check (
    (
      profile_id = auth.uid()
      and exists (
        select 1 from public.groups g
        where g.id          = group_id
          and g.join_policy = 'open'
          and g.deleted_at  is null
      )
    )
    or exists (
      select 1 from public.groups g
      where g.id       = group_id
        and g.owner_id = auth.uid()
    )
    or private.is_group_admin(group_id)
  );

create policy group_members_update on public.group_members
  for update using (
    exists (
      select 1 from public.groups g
      where g.id       = group_id
        and g.owner_id = auth.uid()
    )
    or private.is_group_admin(group_id)
  );