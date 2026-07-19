-- supabase/tests/012_test.sql
begin;
select plan(20);

select has_table('public', 'reactions', 'reactions exists');
select has_table('public', 'likes',     'likes exists');
select has_table('public', 'follows',   'follows exists');

-- seeded reactions
select results_eq(
  $$select count(*)::int from public.reactions
    where kind = 'system'$$,
  array[7], '7 system reactions seeded'
);

-- key columns
select has_column('public', 'likes', 'reaction',
  'likes has reaction');
select has_column('public', 'likes', 'entity_kind',
  'likes has entity_kind');
select has_column('public', 'follows', 'notification_level',
  'follows has notification_level');
select has_column('public', 'follows', 'aspect',
  'follows has aspect');

-- unique constraints
select col_is_unique('public', 'likes',
  array['profile_id','entity_id'],
  'one like per user per entity');
select col_is_unique('public', 'follows',
  array['profile_id','entity_id'],
  'one follow per user per entity');
select col_is_unique('public', 'reactions', 'code',
  'reaction codes are unique');

-- plain tables not entities
select hasnt_trigger('public', 'likes',
  'trg_entity_insert_like',
  'likes is NOT an entity');
select hasnt_trigger('public', 'follows',
  'trg_entity_insert_follow',
  'follows is NOT an entity');

-- triggers
select has_trigger('public', 'likes',
  'trg_handle_like',
  'handle_like trigger exists');
select has_trigger('public', 'follows',
  'trg_sync_follow_subscription',
  'sync follow subscription trigger exists');

-- view
select has_view('public', 'entity_engagement',
  'entity_engagement view exists');

-- functions
select has_function('public', 'create_custom_reaction',
  array['text','text','text'],
  'create_custom_reaction exists');
select has_function('public', 'get_follow_counts',
  array['uuid'],
  'get_follow_counts exists');

-- validate_reaction returns false for unknown code
select results_eq(
  $$select private.validate_reaction(
      'nonexistent_code',
      '00000000-0000-0000-0000-000000000001'::uuid
    )$$,
  array[false],
  'validate_reaction returns false for unknown code'
);

-- validate_reaction returns true for system reaction
select results_eq(
  $$select private.validate_reaction(
      'like',
      '00000000-0000-0000-0000-000000000001'::uuid
    )$$,
  array[true],
  'validate_reaction returns true for system like'
);

select * from finish();
rollback;