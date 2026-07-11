-- supabase/tests/002_test.sql
begin;
select plan(8);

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

select * from finish();
rollback;