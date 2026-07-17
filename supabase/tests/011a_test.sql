-- supabase/tests/011a_test.sql
begin;
select plan(18);

select has_table('public', 'currencies',       'currencies exists');
select has_table('public', 'currency_ledger',  'currency_ledger exists');
select has_table('public', 'point_rules',      'point_rules exists');
select has_table('public', 'level_thresholds', 'level_thresholds exists');
select has_table('public', 'votes',            'votes exists');

-- seeded correctly
select results_eq(
  'select count(*)::int from public.currencies',
  array[4], '4 currencies seeded'
);
select results_eq(
  'select count(*)::int from public.level_thresholds',
  array[10], '10 levels seeded'
);

-- key columns
select has_column('public', 'currency_ledger', 'balance_after',
  'ledger has balance_after snapshot');
select has_column('public', 'votes', 'context',
  'votes has context');
select has_column('public', 'votes', 'value',
  'votes has value');

-- vote value constraint
select col_has_check('public', 'votes', 'value',
  'votes value is -1 or 1');

-- unique vote per user per entity per context
select col_is_unique('public', 'votes',
  array['entity_id','voter_id','context'],
  'one vote per user per entity per context');

-- views exist
select has_view('public', 'currency_balances',
  'currency_balances view exists');
select has_view('public', 'entity_vote_scores',
  'entity_vote_scores view exists');
select has_view('public', 'profile_levels',
  'profile_levels view exists');

-- functions
select has_function('public', 'award_points',
  array['uuid','text','uuid','text'],
  'award_points exists');
select has_function('public', 'spend_points',
  array['uuid','text','numeric','text','uuid','text'],
  'spend_points exists');

-- trigger: points awarded on document create
select has_trigger('public', 'documents',
  'trg_award_points_document',
  'points trigger on documents exists');

select * from finish();
rollback;