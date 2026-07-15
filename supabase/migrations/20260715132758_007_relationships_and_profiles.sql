-- ============================================================
-- ENUMS: must be created before any table references them
-- ============================================================
create type relationship_tier as enum (
  'blocked',
  'none',
  'follower',
  'following',
  'acquaintance',
  'friend',
  'close_friend',
  'selected',
  'guardian',
  'professional'
);


-- ============================================================
-- RELATIONSHIPS
-- Asymmetric directed pairs: what I call you vs what you call me
-- ============================================================
create table public.relationships (
  id         uuid primary key default gen_random_uuid(),
  from_id    uuid not null references public.profiles(id) on delete cascade,
  to_id      uuid not null references public.profiles(id) on delete cascade,
  tier       relationship_tier not null default 'none',
  note       text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (from_id, to_id),
  check (from_id != to_id)
);

create trigger trg_relationships_updated_at
  before update on public.relationships
  for each row execute function private.set_updated_at();

create index idx_relationships_from
  on public.relationships (from_id, tier);
create index idx_relationships_to
  on public.relationships (to_id, tier);
create index idx_relationships_blocked
  on public.relationships (from_id)
  where tier = 'blocked';

alter table public.relationships enable row level security;

create policy relationships_select on public.relationships
  for select using (
    from_id = auth.uid() or to_id = auth.uid()
  );
create policy relationships_insert on public.relationships
  for insert with check (from_id = auth.uid());
create policy relationships_update on public.relationships
  for update using (from_id = auth.uid());
create policy relationships_delete on public.relationships
  for delete using (from_id = auth.uid());


-- ============================================================
-- NAMED RELATIONSHIP LISTS
-- ============================================================
create table public.relationship_lists (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.profiles(id) on delete cascade,
  name        text not null check (length(trim(name)) > 0),
  description text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (owner_id, name)
);

create trigger trg_relationship_lists_updated_at
  before update on public.relationship_lists
  for each row execute function private.set_updated_at();

create table public.relationship_list_members (
  list_id    uuid not null
    references public.relationship_lists(id) on delete cascade,
  profile_id uuid not null
    references public.profiles(id) on delete cascade,
  added_at   timestamptz not null default now(),
  primary key (list_id, profile_id)
);

alter table public.relationship_lists enable row level security;
alter table public.relationship_list_members enable row level security;

create policy rel_lists_select on public.relationship_lists
  for select using (owner_id = auth.uid());
create policy rel_lists_insert on public.relationship_lists
  for insert with check (owner_id = auth.uid());
create policy rel_lists_update on public.relationship_lists
  for update using (owner_id = auth.uid());
create policy rel_lists_delete on public.relationship_lists
  for delete using (owner_id = auth.uid());

create policy rel_list_members_select on public.relationship_list_members
  for select using (
    exists (
      select 1 from public.relationship_lists rl
      where rl.id = list_id and rl.owner_id = auth.uid()
    )
  );
create policy rel_list_members_insert on public.relationship_list_members
  for insert with check (
    exists (
      select 1 from public.relationship_lists rl
      where rl.id = list_id and rl.owner_id = auth.uid()
    )
  );
create policy rel_list_members_delete on public.relationship_list_members
  for delete using (
    exists (
      select 1 from public.relationship_lists rl
      where rl.id = list_id and rl.owner_id = auth.uid()
    )
  );


-- ============================================================
-- PROFILE ATTRIBUTES
-- Per-attribute visibility gated by relationship tier
-- ============================================================
create table public.profile_attributes (
  id         uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  key        text not null,
  value      text not null,
  visible_to relationship_tier[] not null default array[
    'acquaintance','friend','close_friend',
    'selected','guardian','professional','following'
  ]::relationship_tier[],
  is_public  bool not null default false,
  order_key  text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (profile_id, key)
);

create trigger trg_profile_attributes_updated_at
  before update on public.profile_attributes
  for each row execute function private.set_updated_at();

create index idx_profile_attributes_profile
  on public.profile_attributes (profile_id);

alter table public.profile_attributes enable row level security;

create policy profile_attributes_select on public.profile_attributes
  for select using (
    profile_id = auth.uid()
    or is_public = true
    or exists (
      select 1 from public.relationships r
      where r.from_id = auth.uid()
        and r.to_id   = profile_id
        and r.tier    = any(visible_to)
    )
  );
create policy profile_attributes_insert on public.profile_attributes
  for insert with check (profile_id = auth.uid());
create policy profile_attributes_update on public.profile_attributes
  for update using (profile_id = auth.uid());
create policy profile_attributes_delete on public.profile_attributes
  for delete using (profile_id = auth.uid());


-- ============================================================
-- IDENTITY TAGS
-- Badges displayed on a profile
-- ============================================================
create table public.identity_tags (
  id               uuid primary key default gen_random_uuid(),
  profile_id       uuid not null
    references public.profiles(id) on delete cascade,
  kind             text not null check (kind in (
    'credential','role','accomplishment',
    'affiliation','index_recognition','custom'
  )),
  label            text not null,
  source_entity_id uuid
    references public.entities(id) on delete set null,
  visibility       visibility_level not null default 'public',
  display_position text not null default 'profile_card'
    check (display_position in ('profile_card','full_profile','hidden')),
  order_key        text,
  created_at       timestamptz not null default now()
);

create index idx_identity_tags_profile
  on public.identity_tags (profile_id, display_position);

alter table public.identity_tags enable row level security;

create policy identity_tags_select on public.identity_tags
  for select using (
    visibility in ('public','unlisted')
    or profile_id = auth.uid()
  );
create policy identity_tags_insert on public.identity_tags
  for insert with check (profile_id = auth.uid());
create policy identity_tags_update on public.identity_tags
  for update using (profile_id = auth.uid());
create policy identity_tags_delete on public.identity_tags
  for delete using (profile_id = auth.uid());


-- ============================================================
-- HELPER: get relationship tier between two profiles
-- ============================================================
create or replace function public.get_relationship_tier(
  p_from_id uuid,
  p_to_id   uuid
) returns public.relationship_tier language sql security definer
set search_path = '' as $$
  select coalesce(
    (
      select tier from public.relationships
      where from_id = p_from_id
        and to_id   = p_to_id
    ),
    'none'::public.relationship_tier
  );
$$;


-- ============================================================
-- FIX: remove 'calendars' from has_access until built
-- Migration 005 added a calendars case with no backing table.
-- Returns false for unknown tables instead of erroring.
-- Re-added when calendars migration is built.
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
    when 'folders', 'documents' then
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
-- GRANTS
-- ============================================================
grant usage on schema public to anon, authenticated;

grant select on public.relationships to authenticated;
grant insert, update, delete on public.relationships to authenticated;

grant select on public.relationship_lists to authenticated;
grant insert, update, delete on public.relationship_lists to authenticated;

grant select on public.relationship_list_members to authenticated;
grant insert, delete on public.relationship_list_members to authenticated;

grant select on public.profile_attributes to authenticated;
grant insert, update, delete on public.profile_attributes to authenticated;

grant select on public.identity_tags to anon, authenticated;
grant insert, update, delete on public.identity_tags to authenticated;

grant execute on function public.get_relationship_tier(uuid, uuid)
  to authenticated;