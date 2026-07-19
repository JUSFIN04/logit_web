-- supabase/tests/011d_test.sql
begin;
select plan(18);

select has_table('public', 'entity_flag_definitions',
  'flag definitions exist');
select has_table('public', 'entity_flags',
  'entity_flags exists');
select has_table('public', 'entity_flag_support',
  'flag support exists');
select has_table('public', 'entity_recognition_tags',
  'recognition tags exist');
select has_table('public', 'platform_rule_violations',
  'violations table exists');
select has_table('public', 'moderation_tasks',
  'moderation tasks exist');

-- seeded correctly
select results_eq(
  $$select count(*)::int from public.entity_flag_definitions
    where severity is not null$$,
  array[10], '10 concern flag definitions seeded'
);
select results_eq(
  $$select count(*)::int from public.entity_flag_definitions
    where severity is null$$,
  array[6], '6 recognition tag definitions seeded'
);

-- plain tables not entities
select hasnt_trigger('public', 'entity_flags',
  'trg_entity_insert_entity_flag',
  'entity_flags is NOT an entity (no entity trigger)'
);
select hasnt_trigger('public', 'entity_recognition_tags',
  'trg_entity_insert_entity_recognition_tag',
  'recognition_tags is NOT an entity'
);

-- triggers that DO exist
select has_trigger('public', 'entity_flags',
  'trg_entity_flags_updated_at',
  'updated_at trigger on flags');
select has_trigger('public', 'entity_flag_support',
  'trg_sync_flag_support',
  'support count sync trigger exists');
select has_trigger('public', 'entity_flags',
  'trg_emit_flag_event',
  'flag event emission trigger exists');
select has_trigger('public', 'platform_rule_violations',
  'trg_create_violation_task',
  'violation task creation trigger exists');

-- indexes
select has_index('public', 'entity_flags',
  'idx_entity_flags_entity',
  'entity flags index exists');
select has_index('public', 'moderation_tasks',
  'idx_moderation_tasks_pending',
  'moderation tasks pending index exists');

-- severity constraint
select col_has_check('public', 'platform_rule_violations',
  'severity', 'severity check constraint exists');

-- unique recognition per entity per tag
select col_is_unique('public', 'entity_recognition_tags',
  array['entity_id','tag_code'],
  'one recognition tag per entity per code'
);

select * from finish();
rollback;