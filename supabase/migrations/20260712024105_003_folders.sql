-- ============================================================
-- FOLDERS: self-nesting content containers
-- Shareable entities — permissions apply directly here
-- and inherit downward to documents inside them
-- ============================================================
create table public.folders (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  parent_id uuid references public.folders(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  visibility visibility_level not null default 'private',
  order_key text,
  -- soft delete
  deleted_at timestamptz,
  deleted_by uuid references public.profiles(id),
  delete_reason text,
  -- audit
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- updated_at trigger
create trigger trg_folders_updated_at
  before update on public.folders
  for each row execute function private.set_updated_at();

-- indexes
create index idx_folders_owner
  on public.folders (owner_id)
  where deleted_at is null;

create index idx_folders_parent
  on public.folders (parent_id)
  where deleted_at is null;

create index idx_folders_visibility
  on public.folders (visibility)
  where deleted_at is null;


-- ============================================================
-- ENTITY TRIGGER: register folder in entities on insert
-- ============================================================
create or replace function private.entity_insert_folder()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  -- if id was not provided, generate one via entities
  if new.id is null then
    insert into public.entities (id, kind)
    values (gen_random_uuid(), 'folder')
    returning id into new.id;
  else
    insert into public.entities (id, kind)
    values (new.id, 'folder');
  end if;
  return new;
end;
$$;

create trigger trg_entity_insert_folder
  before insert on public.folders
  for each row execute function private.entity_insert_folder();


-- ============================================================
-- CYCLE PREVENTION: no folder can be its own ancestor
-- This prevents infinite recursion in _acl_check later
-- ============================================================
create or replace function private.prevent_folder_cycle()
returns trigger language plpgsql security definer
set search_path = '' as $$
declare
  v_max_depth int;
begin
  -- nothing to check if no parent
  if new.parent_id is null then
    return new;
  end if;

  -- immediate self-reference
  if new.parent_id = new.id then
    raise exception 'A folder cannot be its own parent';
  end if;

  -- get configured max depth
  select (value #>> '{}')::int
  into v_max_depth
  from public.system_settings
  where key = 'max_folder_depth';

  v_max_depth := coalesce(v_max_depth, 15);

  -- walk up the ancestor chain looking for a cycle
  if exists (
    with recursive ancestors as (
      -- start at the proposed parent
      select id, parent_id, 1 as depth
      from public.folders
      where id = new.parent_id

      union all

      -- walk up
      select f.id, f.parent_id, a.depth + 1
      from public.folders f
      inner join ancestors a on f.id = a.parent_id
      where a.depth < v_max_depth
    )
    select 1 from ancestors where id = new.id
  ) then
    raise exception
      'Moving this folder here would create a cycle';
  end if;

  return new;
end;
$$;

-- fires on insert (new folder with parent) AND
-- on update (moving a folder to a new parent)
create trigger trg_prevent_folder_cycle
  before insert or update of parent_id on public.folders
  for each row
  when (new.parent_id is not null)
  execute function private.prevent_folder_cycle();


-- ============================================================
-- RLS POLICIES
-- Note: _acl_check and has_access don't exist yet (migration 005)
-- For now we use simple owner-based policies
-- These will be REPLACED in migration 005 with full ACL
-- ============================================================
alter table public.folders enable row level security;

-- temporary simple policies — replaced in migration 005
create policy folders_select_simple on public.folders
  for select using (
    owner_id = auth.uid()
    or visibility in ('public', 'unlisted')
  );

create policy folders_insert on public.folders
  for insert with check (
    owner_id = auth.uid()
  );

create policy folders_update_simple on public.folders
  for update using (
    owner_id = auth.uid()
  );

create policy folders_delete on public.folders
  for delete using (
    owner_id = auth.uid()
  );

-- ============================================================
-- HELPER: get folder tree for a user
-- Returns all folders the current user can see,
-- ordered so parents always come before children
-- ============================================================
create or replace function public.get_folder_tree(
  p_parent_id uuid default null
)
returns table (
  id uuid,
  name text,
  parent_id uuid,
  owner_id uuid,
  visibility visibility_level,
  order_key text,
  depth int,
  path text
) language sql security definer
set search_path = '' as $$
  with recursive tree as (
    -- root folders (or children of specified parent)
    select
      f.id, f.name, f.parent_id, f.owner_id,
      f.visibility, f.order_key,
      0 as depth,
      f.name as path
    from public.folders f
    where f.deleted_at is null
      and (
        p_parent_id is null and f.parent_id is null
        or f.parent_id = p_parent_id
      )
      and (
        f.owner_id = auth.uid()
        or f.visibility in ('public', 'unlisted')
      )

    union all

    -- children
    select
      f.id, f.name, f.parent_id, f.owner_id,
      f.visibility, f.order_key,
      t.depth + 1,
      t.path || ' / ' || f.name
    from public.folders f
    inner join tree t on f.parent_id = t.id
    where f.deleted_at is null
      and t.depth < 14  -- one less than max_folder_depth
  )
  select * from tree
  order by depth, order_key nulls last, name;

$$;

-- ============================================================
-- GRANTS: allow anon and authenticated roles to use this table
-- RLS policies above control what each role can actually see
-- Without these grants, Postgres rejects before RLS runs
-- ============================================================
grant usage on schema public to anon, authenticated;

grant select on public.folders to anon, authenticated;
grant insert, update, delete on public.folders to authenticated;

grant execute on function public.get_folder_tree(uuid)
  to anon, authenticated;