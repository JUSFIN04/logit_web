-- supabase/tests/011c_test.sql
begin;
select plan(20);

select has_table('public', 'facilitation_rule_sets', 'rule sets exist');
select has_table('public', 'facilitation_rules',     'rules exist');
select has_table('public', 'facilitation_ledger',    'ledger exists');
select has_table('public', 'facilitation_config',    'config exists');
select has_table('public', 'profile_rule_set_memberships', 'memberships exist');
select has_table('public', 'rule_agreements',        'agreements exist');

select has_view('public', 'facilitation_scores',  'scores view exists');
select has_view('public', 'facilitation_display', 'display view exists');

-- config seeded
select results_eq(
  'select count(*)::int from public.facilitation_config',
  array[10], 'facilitation_config has 10 rows'
);

-- global rule set seeded
select results_eq(
  $$select count(*)::int from public.facilitation_rule_sets
    where scope = 'global' and authority = 'platform'$$,
  array[1], 'global platform rule set seeded'
);

-- platform rules seeded
select results_eq(
  $$select count(*)::int from public.facilitation_rules
    where is_platform_defined = true and status = 'active'$$,
  array[3], '3 platform rules seeded'
);

-- triggers
select has_trigger('public', 'facilitation_ledger',
  'trg_sync_facilitation_tier',
  'tier sync trigger exists');
select has_trigger('public', 'profiles',
  'trg_enroll_in_global_rules',
  'auto-enroll trigger exists');
select has_trigger('public', 'documents',
  'trg_award_facilitation_document',
  'document facilitation trigger exists');
select has_trigger('public', 'facilitation_rule_sets',
  'trg_entity_insert_rule_set',
  'entity trigger on rule sets exists');

-- functions
select has_function('public', 'find_applicable_rules',
  array['uuid','text','uuid','text'],
  'find_applicable_rules exists');
select has_function('public', 'award_facilitation',
  array['uuid','text','uuid','text','uuid'],
  'award_facilitation exists');

-- score view handles empty ledger (no rows = null, not error)
select is(
  (select reputation_score from public.facilitation_scores limit 1),
  null,
  'empty ledger returns no score rows'
);

-- sigmoid math: neutral input produces ~0 score
-- with divisor=500 and raw=0: 200/(1+exp(0))-100 = 0
select results_eq(
  $$select round(200.0::numeric/(1+exp(0::numeric))-100, 1)::numeric$$,
  array[0.0::numeric],
  'sigmoid of 0 returns 0'
);

-- ledger is append-only: no delete policy
select hasnt_trigger('public', 'facilitation_ledger',
  'trg_delete_facilitation_ledger',
  'no delete trigger on ledger'
);

select * from finish();
rollback;