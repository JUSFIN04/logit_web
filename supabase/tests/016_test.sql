-- supabase/tests/016_test.sql
begin;
select plan(18);

select has_table('public', 'tag_categories',    'tag_categories exists');
select has_table('public', 'tags',              'tags exists');
select has_table('public', 'entity_tags',       'entity_tags exists');
select has_table('public', 'tag_synonyms',      'tag_synonyms exists');
select has_table('public', 'tag_relationships', 'tag_relationships exists');

-- seeded correctly
select results_eq(
  'select count(*)::int from public.tag_categories',
  array[10], '10 tag categories seeded'
);
select results_eq(
  $$select count(*)::int from public.tags where is_platform = true$$,
  array[20], '20 platform tags seeded'
);

-- unique constraints
select col_is_unique('public', 'tags', 'code',
  'tag codes are unique');
select col_is_unique('public', 'tag_synonyms', 'synonym',
  'synonyms are unique globally');

-- composite PK on entity_tags
select col_is_pk('public', 'entity_tags',
  array['tag_id','entity_id'],
  'entity_tags PK is (tag_id, entity_id)');

-- self-relationship prevented
select col_has_check('public', 'tag_relationships', 'from_tag_id',
  'self-relationship check exists');

-- triggers
select has_trigger('public', 'entity_tags',
  'trg_sync_tag_usage',
  'usage count sync trigger exists');
select has_trigger('public', 'tags',
  'trg_sync_tag_search',
  'tag search sync trigger exists');
select has_trigger('public', 'entity_tags',
  'trg_sync_entity_search_tags',
  'entity search tags sync trigger exists');

-- functions
select has_function('public', 'search_tags',
  array['text','text','int'],
  'search_tags exists');
select has_function('public', 'get_entity_tags',
  array['uuid'],
  'get_entity_tags exists');
select has_function('public', 'get_related_tags',
  array['uuid','int'],
  'get_related_tags exists');

-- usage count starts at 0
select results_eq(
  $$select usage_count from public.tags
    where code = 'technology'$$,
  array[0],
  'usage_count starts at 0'
);

select * from finish();
rollback;