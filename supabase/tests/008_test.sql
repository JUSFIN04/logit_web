-- supabase/tests/008_test.sql
begin;
select plan(17);

-- tables exist
select has_table('public', 'groups',          'groups table exists');
select has_table('public', 'group_members',   'group_members table exists');
select has_table('public', 'community_roles', 'community_roles table exists');

-- key columns
select has_column('public', 'groups', 'slug',
  'groups has slug');
select has_column('public', 'groups', 'join_policy',
  'groups has join_policy');
select has_column('public', 'groups', 'deleted_at',
  'groups has soft delete');
select has_column('public', 'group_members', 'role',
  'group_members has role');
select has_column('public', 'group_members', 'invited_by',
  'group_members has invited_by');

-- constraints
select col_is_unique('public', 'groups', 'slug',
  'group slug is unique');

-- triggers
select has_trigger('public', 'groups',
  'trg_entity_insert_group',
  'entity trigger exists on groups');
select has_trigger('public', 'groups',
  'trg_add_group_owner',
  'owner auto-added as member trigger exists');
select has_trigger('public', 'groups',
  'trg_sync_group_search',
  'group search trigger exists');
select has_trigger('public', 'groups',
  'trg_groups_updated_at',
  'updated_at trigger exists');

-- indexes
select has_index('public', 'group_members',
  'idx_group_members_profile',
  'group members profile index exists');

-- functions
select has_function('public', 'is_group_member',
  array['uuid','uuid'],
  'is_group_member exists');
select has_function('public', 'get_group_role',
  array['uuid','uuid'],
  'get_group_role exists');

-- group grant wired into _acl_check
-- verify _acl_check still works correctly after the rewrite
select results_eq(
  $$select private._acl_check(
      'folders',
      '00000000-0000-0000-0000-000000000000'::uuid,
      'viewer'::acl_role,
      '00000000-0000-0000-0000-000000000001'::uuid
    )$$,
  array[false],
  '_acl_check returns false for nonexistent entity'
);

select * from finish();
rollback;