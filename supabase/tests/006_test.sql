-- supabase/tests/006_test.sql
begin;
select plan(13);

select has_table('public', 'search_index',    'search_index exists');
select has_table('public', 'jobs',            'jobs exists');
select has_table('public', 'scheduled_tasks', 'scheduled_tasks exists');

select has_column('public', 'search_index', 'fts',
  'search_index has fts column');
select has_column('public', 'search_index', 'tags',
  'search_index has tags column');
select has_column('public', 'jobs', 'visible_after',
  'jobs has visible_after for backoff');
select has_column('public', 'jobs', 'max_attempts',
  'jobs has max_attempts');

select has_index('public', 'search_index', 'idx_search_fts',
  'GIN index on fts exists');
select has_index('public', 'jobs', 'idx_jobs_claimable',
  'claimable jobs index exists');
select has_index('public', 'scheduled_tasks', 'idx_scheduled_tasks_due',
  'scheduled tasks due index exists');

select has_trigger('public', 'documents', 'trg_sync_document_search',
  'document search trigger exists');
select has_trigger('public', 'profiles',  'trg_sync_profile_search',
  'profile search trigger exists');

select has_function('public', 'search_entities',
  array['text','text[]','int','int'],
  'search_entities function exists');

select * from finish();
rollback;