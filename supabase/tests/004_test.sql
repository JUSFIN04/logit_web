-- supabase/tests/004_test.sql
begin;
select plan(14);

-- tables exist
select has_table('public', 'documents', 'documents table exists');
select has_table('public', 'sections', 'sections table exists');
select has_table('public', 'document_items', 'document_items table exists');
select has_table('public', 'entity_files', 'entity_files table exists');
select has_table('public', 'entity_revisions', 'entity_revisions table exists');

-- key columns
select has_column('public', 'documents', 'folder_id',
  'documents has folder_id');
select has_column('public', 'documents', 'deleted_at',
  'documents has soft delete');
select has_column('public', 'documents', 'last_verified_at',
  'documents has freshness signal');
select has_column('public', 'document_items', 'type',
  'document_items has type');
select has_column('public', 'document_items', 'content',
  'document_items has content jsonb');

-- triggers exist
select has_trigger('public', 'documents',
  'trg_entity_insert_document', 'document entity trigger exists');
select has_trigger('public', 'documents',
  'trg_capture_document_revision', 'revision trigger exists');
select has_trigger('public', 'sections',
  'trg_entity_insert_section', 'section entity trigger exists');
select has_trigger('public', 'document_items',
  'trg_entity_insert_document_item', 'item entity trigger exists');

select * from finish();
rollback;