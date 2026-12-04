begin;
select plan(4);

select is(
  private.can_access_entity('group', gen_random_uuid(), 'editor'),
  false,
  'anonymous group editor checks deny access'
);
select set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
select is(
  private.can_access_entity('group', gen_random_uuid(), 'viewer'),
  false,
  'nonmembers cannot access group tags as viewers'
);
select is(
  private.can_access_entity('group', gen_random_uuid(), 'editor'),
  false,
  'group editor checks resolve the two-argument admin helper'
);
select is(
  private.can_access_entity('group', gen_random_uuid(), 'admin'),
  false,
  'group admin checks resolve without ambiguous overloads'
);

select * from finish();
rollback;
