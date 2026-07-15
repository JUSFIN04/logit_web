-- supabase/tests/005_test.sql
begin;
select plan(16);

-- tables and functions exist
select has_table('public', 'permissions', 'permissions table exists');
select has_function('private', '_acl_check',
  array['text','uuid','acl_role','uuid'],
  '_acl_check exists');
select has_function('private', 'has_access',
  array['text','uuid','acl_role'],
  'has_access exists');
select has_function('public', 'share_entity',
  array['text','uuid','uuid','acl_role','timestamptz'],
  'share_entity exists');

-- role_rank returns correct values
select results_eq(
  'select private.role_rank(''owner''::acl_role)',
  array[4], 'owner rank = 4'
);
select results_eq(
  'select private.role_rank(''admin''::acl_role)',
  array[3], 'admin rank = 3'
);
select results_eq(
  'select private.role_rank(''editor''::acl_role)',
  array[2], 'editor rank = 2'
);
select results_eq(
  'select private.role_rank(''viewer''::acl_role)',
  array[1], 'viewer rank = 1'
);

-- permissions unique constraint
select col_is_unique(
  'public', 'permissions',
  array['entity_table','entity_id','principal_type','principal_id'],
  'permissions unique constraint exists'
);

-- expires_at column exists
select has_column('public', 'permissions', 'expires_at',
  'permissions has expires_at');

-- old temporary policies are gone
select hasnt_trigger('public', 'folders',
  'folders_select_simple',
  'temporary folder select policy removed');

-- indexes exist
select has_index('public', 'permissions',
  'idx_permissions_entity', 'entity index exists');
select has_index('public', 'permissions',
  'idx_permissions_principal', 'principal index exists');

-- entity_table check constraint
select col_has_check('public', 'permissions', 'entity_table',
  'entity_table has check constraint');

-- no auth.uid() means no access
-- (test this by calling _acl_check with a null uid)
select results_eq(
  $$select private._acl_check(
      'folders',
      '00000000-0000-0000-0000-000000000000'::uuid,
      'viewer'::acl_role,
      null::uuid
    )$$,
  array[false],
  'null uid returns false'
);

-- nonexistent entity returns false
select results_eq(
  $$select private._acl_check(
      'folders',
      '00000000-0000-0000-0000-000000000000'::uuid,
      'viewer'::acl_role,
      '00000000-0000-0000-0000-000000000001'::uuid
    )$$,
  array[false],
  'nonexistent entity returns false'
);

select * from finish();
rollback;