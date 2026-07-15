-- supabase/tests/007_test.sql
begin;
select plan(16);

-- tables exist
select has_table('public', 'relationships',
  'relationships table exists');
select has_table('public', 'relationship_lists',
  'relationship_lists table exists');
select has_table('public', 'relationship_list_members',
  'relationship_list_members table exists');
select has_table('public', 'profile_attributes',
  'profile_attributes table exists');
select has_table('public', 'identity_tags',
  'identity_tags table exists');

-- key columns
select has_column('public', 'relationships', 'tier',
  'relationships has tier');
select has_column('public', 'relationships', 'from_id',
  'relationships has from_id');
select has_column('public', 'relationships', 'to_id',
  'relationships has to_id');
select has_column('public', 'profile_attributes', 'visible_to',
  'profile_attributes has visible_to');
select has_column('public', 'identity_tags', 'display_position',
  'identity_tags has display_position');

-- self-relationship prevented
select results_eq(
  $$select exists (
      select 1
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid
      join pg_namespace n on n.oid = t.relnamespace
      where n.nspname = 'public'
        and t.relname = 'relationships'
        and c.contype = 'c'
        and pg_get_constraintdef(c.oid) ilike '%from_id <> to_id%'
    )$$,
  array[true],
  'self-relationship check exists'
);

-- unique constraints
select col_is_unique('public', 'relationships',
  array['from_id','to_id'],
  'relationships unique per pair');
select col_is_unique('public', 'relationship_lists',
  array['owner_id','name'],
  'list name unique per owner');

-- triggers
select has_trigger('public', 'relationships',
  'trg_relationships_updated_at',
  'relationships updated_at trigger exists');

-- function exists
select has_function('public', 'get_relationship_tier',
  array['uuid','uuid'],
  'get_relationship_tier exists');

-- has_access no longer references calendars
-- verify it returns false for unknown tables rather than erroring
select results_eq(
  $$select private.has_access(
      'calendars',
      '00000000-0000-0000-0000-000000000000'::uuid,
      'viewer'::acl_role
    )$$,
  array[false],
  'has_access returns false for unknown table (calendars not yet built)'
);

select * from finish();
rollback;