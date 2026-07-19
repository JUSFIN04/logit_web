-- supabase/tests/011e_test.sql
begin;
select plan(16);

select has_table('public', 'entity_standing',
  'entity_standing exists');
select has_table('public', 'standing_refresh_jobs',
  'standing_refresh_jobs exists');

-- scalar fields only, no jsonb blobs
select has_column('public', 'entity_standing',
  'active_flag_count', 'has active_flag_count');
select has_column('public', 'entity_standing',
  'highest_flag_severity', 'has highest_flag_severity');
select has_column('public', 'entity_standing',
  'reputation_score', 'has reputation_score');
select has_column('public', 'entity_standing',
  'reputation_tier', 'has reputation_tier');
select has_column('public', 'entity_standing',
  'last_computed_at', 'has last_computed_at');

-- no jsonb columns (pure cache, scalar only)
select hasnt_column('public', 'entity_standing',
  'active_flags', 'no jsonb active_flags blob');
select hasnt_column('public', 'entity_standing',
  'active_recognition', 'no jsonb recognition blob');

-- standing_refresh_jobs uses entity_id as PK (debounce)
select col_is_pk('public', 'standing_refresh_jobs',
  'entity_id', 'entity_id is PK on refresh jobs');

-- triggers
select has_trigger('public', 'entity_flags',
  'trg_queue_standing_refresh_flags',
  'flag changes queue standing refresh');
select has_trigger('public', 'entity_recognition_tags',
  'trg_queue_standing_refresh_recognition',
  'recognition changes queue standing refresh');
select has_trigger('public', 'profiles',
  'trg_queue_standing_on_tier_change',
  'tier changes queue standing refresh');

-- functions
select has_function('public', 'get_entity_standing',
  array['uuid'], 'get_entity_standing exists');
select has_function('public', 'get_entity_rules_index',
  array['uuid','text'], 'get_entity_rules_index exists');

-- standing refresh job deduplication
-- inserting same entity_id twice should produce one row
do $$
declare v_id uuid := gen_random_uuid();
begin
  insert into public.entities (id, kind) values (v_id, 'document');
  insert into public.standing_refresh_jobs (entity_id) values (v_id);
  insert into public.standing_refresh_jobs (entity_id) values (v_id)
    on conflict (entity_id) do update set created_at = now();
end;
$$;

select results_eq(
  $$select count(*)::int from public.standing_refresh_jobs$$,
  array[1],
  'duplicate refresh jobs collapse to one row'
);

select * from finish();
rollback;