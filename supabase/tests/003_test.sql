-- supabase/tests/003_test.sql
begin;
select plan(12);

-- table exists with correct columns
select has_table('public', 'folders', 'folders table exists');
select has_column('public', 'folders', 'name', 'folders has name');
select has_column('public', 'folders', 'parent_id', 'folders has parent_id');
select has_column('public', 'folders', 'owner_id', 'folders has owner_id');
select has_column('public', 'folders', 'deleted_at', 'folders has deleted_at');
select has_column('public', 'folders', 'order_key', 'folders has order_key');

-- triggers exist
select has_trigger(
  'public', 'folders', 'trg_entity_insert_folder',
  'entity insert trigger exists'
);
select has_trigger(
  'public', 'folders', 'trg_prevent_folder_cycle',
  'cycle prevention trigger exists'
);
select has_trigger(
  'public', 'folders', 'trg_folders_updated_at',
  'updated_at trigger exists'
);

-- indexes exist
select has_index(
  'public', 'folders', 'idx_folders_owner',
  'owner index exists'
);
select has_index(
  'public', 'folders', 'idx_folders_parent',
  'parent index exists'
);

-- function exists
select has_function(
  'public', 'get_folder_tree',
  'get_folder_tree function exists'
);

select * from finish();
rollback;