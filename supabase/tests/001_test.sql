begin;
select plan(4);

select has_extension('pgcrypto', 'pgcrypto is installed');
select has_schema('private', 'private schema exists');
select results_eq(
  'select count(*)::int from public.entity_kinds',
  array[22],
  'entity_kinds has correct seed count'
);
select results_eq(
  'select count(*)::int from public.feature_flags where is_enabled = false',
  array[13],
  'all feature flags start disabled'
);

select * from finish();
rollback;