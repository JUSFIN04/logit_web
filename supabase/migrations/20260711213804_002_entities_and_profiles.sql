-- ============================================================
-- ENTITIES: universal object registry
-- Every significant object in the system registers here
-- via a BEFORE INSERT trigger on each domain table
-- ============================================================
create table public.entities (
  id uuid primary key default gen_random_uuid(),
  kind text not null references public.entity_kinds(code),
  created_at timestamptz not null default now()
);

-- RLS: entities are readable if the underlying object is readable
-- We don't put complex RLS here — each domain table's RLS handles it
alter table public.entities enable row level security;

create policy entities_select on public.entities
  for select using (true);
  -- permissive: the domain table's RLS is what actually restricts access
  -- entities itself is just a registry


-- ============================================================
-- PROFILES: one per auth user, auto-created on signup
-- ============================================================
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null,
  display_name text,
  avatar_url text,
  banner_url text,
  bio text,
  profile_type text not null default 'personal'
    check (profile_type in (
      'personal','professional','organization',
      'service','bot','community'
    )),
  trust_level text not null default 'unverified'
    check (trust_level in (
      'unverified','verified','trusted','professional',
      'flagged','restricted','suspended'
    )),
  age_bracket age_bracket not null default 'adult_18_plus',
  visibility visibility_level not null default 'public',
  reputation_tier text not null default 'neutral',
  behavior_tier text not null default 'neutral',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- auto-update updated_at on every change
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

-- indexes
create index idx_profiles_username on public.profiles (username);
create index idx_profiles_visibility on public.profiles (visibility)
  where visibility in ('public','unlisted');

-- RLS
alter table public.profiles enable row level security;

create policy profiles_select on public.profiles
  for select using (
    visibility in ('public','unlisted')
    or id = auth.uid()
  );

create policy profiles_insert on public.profiles
  for insert with check (id = auth.uid());

create policy profiles_update on public.profiles
  for update using (id = auth.uid())
  with check (id = auth.uid());

-- profiles cannot be hard-deleted via RLS
-- deletion happens by deleting the auth.users row (cascade)
create policy profiles_delete on public.profiles
  for delete using (false);


-- ============================================================
-- AUTH TRIGGER: auto-create profile + entity on signup
-- ============================================================
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer
set search_path = '' as $$
declare
  v_username text;
begin
  -- derive username from metadata or generate one
  v_username := coalesce(
    nullif(trim(new.raw_user_meta_data->>'username'), ''),
    'user_' || substr(replace(new.id::text, '-', ''), 1, 8)
  );

  -- ensure username is unique by appending random suffix if needed
  while exists (
    select 1 from public.profiles where username = v_username
  ) loop
    v_username := v_username || '_' || substr(
      replace(gen_random_uuid()::text, '-', ''), 1, 4
    );
  end loop;

  -- register in entities first (profiles.id references entities.id
  -- indirectly via auth.users, so entity must exist)
  insert into public.entities (id, kind)
  values (new.id, 'profile');

  -- create profile
  insert into public.profiles (id, username)
  values (new.id, v_username);

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();


-- ============================================================
-- HELPER: get current user's profile
-- ============================================================
create or replace function public.current_profile()
returns public.profiles language sql security definer
set search_path = '' as $$
  select * from public.profiles where id = auth.uid();

$$;

grant usage on schema public to anon, authenticated;

grant select on public.profiles to anon, authenticated;
grant insert, update, delete on public.profiles to authenticated;

grant select on public.entities to anon, authenticated;

grant execute on function public.current_profile() to authenticated;