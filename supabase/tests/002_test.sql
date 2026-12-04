-- supabase/tests/002_test.sql
begin;
select plan(13);

-- tables exist
select has_table('public', 'entities', 'entities table exists');
select has_table('public', 'profiles', 'profiles table exists');

-- columns exist
select has_column('public', 'profiles', 'username', 'profiles has username');
select has_column('public', 'profiles', 'trust_level', 'profiles has trust_level');
select has_column('public', 'profiles', 'reputation_tier', 'profiles has reputation_tier');

-- constraints
select col_is_unique('public', 'profiles', 'username', 'username is unique');
select col_not_null('public', 'profiles', 'username', 'username is not null');

-- trigger exists
select has_trigger(
  'auth', 'users', 'on_auth_user_created',
  'auth trigger exists'
);

create temporary table signup_test_user (
  id uuid not null default gen_random_uuid()
);
insert into signup_test_user default values;

select lives_ok(
  $$
    insert into auth.users (id, instance_id, aud, role, raw_user_meta_data)
    select
      id,
      '00000000-0000-0000-0000-000000000000'::uuid,
      'authenticated',
      'authenticated',
      jsonb_build_object('username', 'signup_test_' || replace(id::text, '-', ''))
    from signup_test_user;
  $$,
  'signup triggers create a user without duplicate entity errors'
);

select ok(
  exists (
    select 1 from public.profiles
    where id = (select id from signup_test_user)
  ),
  'signup creates a profile'
);

select ok(
  exists (
    select 1 from public.entities
    where id = (select id from signup_test_user) and kind = 'profile'
  ),
  'signup registers the profile entity'
);

select is(
  (
    select count(*) from public.folders as folder
    join public.entities as entity on entity.id = folder.id and entity.kind = 'folder'
    where folder.owner_id = (select id from signup_test_user)
      and folder.name = 'My Documents' and folder.visibility = 'private'
  ),
  1::bigint,
  'signup creates exactly one registered private default folder'
);

select is(
  (
    select count(*) from public.calendars as calendar
    join public.entities as entity on entity.id = calendar.id and entity.kind = 'calendar'
    where calendar.owner_id = (select id from signup_test_user)
      and calendar.name = 'My Calendar' and calendar.visibility = 'private'
  ),
  1::bigint,
  'signup creates exactly one registered private default calendar'
);

select * from finish();
rollback;