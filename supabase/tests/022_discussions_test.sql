begin;
select no_plan();

create temporary table discussion_fixture (
  owner_id uuid default gen_random_uuid(),
  member_id uuid default gen_random_uuid(),
  outsider_id uuid default gen_random_uuid(),
  document_id uuid default gen_random_uuid(),
  group_id uuid default gen_random_uuid(),
  public_post uuid default gen_random_uuid(),
  private_post uuid default gen_random_uuid(),
  scoped_post uuid default gen_random_uuid(),
  group_post uuid default gen_random_uuid(),
  other_reply uuid default gen_random_uuid(),
  form_id uuid default gen_random_uuid(),
  throttle_form uuid default gen_random_uuid(),
  individual_code uuid default gen_random_uuid(),
  shared_code uuid default gen_random_uuid()
);
insert into discussion_fixture default values;
grant select on discussion_fixture to authenticated, anon;
insert into auth.users (id, instance_id, aud, role, raw_user_meta_data)
select id, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated',
  jsonb_build_object('username', 'discussion_' || replace(id::text, '-', ''))
from discussion_fixture, lateral (values (owner_id), (member_id), (outsider_id)) users(id);
insert into public.documents (id, owner_id, title, visibility)
select document_id, owner_id, 'Private insert', 'private' from discussion_fixture;
insert into public.groups (id, owner_id, name, slug, visibility, join_policy)
select group_id, owner_id, 'Discussion group', 'discussion-' || group_id::text, 'private', 'invite_only'
from discussion_fixture;
insert into public.group_members (group_id, profile_id, role)
select group_id, member_id, 'member' from discussion_fixture;
insert into public.discussion_posts (id, author_id, kind, title, body, visibility)
select public_post, owner_id, 'blog', 'Public blog', 'Public body', 'public' from discussion_fixture
union all select private_post, owner_id, 'thread', 'Private thread', 'Private body', 'private' from discussion_fixture;
insert into public.discussion_posts (id, author_id, kind, title, body, visibility, context_table, context_id, document_id)
select scoped_post, owner_id, 'thread', 'Document thread', 'Secret body', 'public', 'documents', document_id, document_id
from discussion_fixture
union all select group_post, owner_id, 'thread', 'Group thread', 'Group body', 'private', 'groups', group_id, null
from discussion_fixture;
insert into public.discussion_replies (id, post_id, author_id, body)
select other_reply, private_post, owner_id, 'Other thread reply' from discussion_fixture;
insert into public.guest_forms (id, owner_id, title, fields, token_hash)
select form_id, owner_id, 'Guest test form',
  '[{"key":"message","label":"Message","type":"textarea","required":true}]'::jsonb, repeat('1', 64)
from discussion_fixture
union all select throttle_form, owner_id, 'Throttle test',
  '[{"key":"message","label":"Message","type":"textarea","required":true}]'::jsonb, repeat('2', 64)
from discussion_fixture;
insert into public.guest_form_codes (id, form_id, kind, label, code_hash, max_uses, expires_at)
select individual_code, form_id, 'individual', 'Host guest label',
  private.hash_share_access_code('invite-code-123'), 1, now() + interval '1 day'
from discussion_fixture
union all select shared_code, form_id, 'shared', 'Shared',
  private.hash_share_access_code('shared-code-123'), 2, now() + interval '1 day'
from discussion_fixture;
insert into public.guest_form_codes (form_id, kind, label, code_hash, max_uses, expires_at, revoked_at)
select form_id, 'shared', 'Expired fixture', private.hash_share_access_code('expired-code-123'), 2, now() - interval '1 day', null
from discussion_fixture
union all select form_id, 'shared', 'Revoked fixture', private.hash_share_access_code('revoked-code-123'), 2, now() + interval '1 day', now()
from discussion_fixture;

select set_config('request.jwt.claim.sub', member_id::text, true) from discussion_fixture;
set local role authenticated;
select is((select count(*) from public.discussion_posts), 2::bigint, 'member sees public and own group posts only');
select is((select count(*) from public.discussion_posts where id = (select scoped_post from discussion_fixture)), 0::bigint,
  'public visibility never overrides a private context');
select is((select count(*) from public.discussion_replies), 0::bigint, 'replies inherit post access');
select throws_ok(
  $$insert into public.discussion_posts (author_id,kind,title,body) values (auth.uid(),'thread','Bypass','Body')$$,
  '42501', null, 'direct publishing writes are denied');
select throws_ok(format($$select public.create_discussion('thread','Denied','Body','public','documents',%L)$$, document_id),
  '42501', null, 'cannot publish in inaccessible context') from discussion_fixture;
select lives_ok(format($$select public.create_discussion('thread','Member thread','Body','private','groups',%L)$$, group_id),
  'members can publish in their group') from discussion_fixture;
select lives_ok(format($$select public.reply_to_discussion(%L,'Member reply')$$, group_post),
  'members can reply in their group') from discussion_fixture;
select throws_ok(format($$select public.reply_to_discussion(%L,'Cross-thread reply',%L)$$, group_post, other_reply),
  'P0001', null, 'reply parents cannot cross thread boundaries') from discussion_fixture;
select throws_ok(format($$select public.update_discussion(%L,'lock')$$, group_post),
  '42501', null, 'ordinary group members cannot moderate other posts') from discussion_fixture;
select is(jsonb_array_length(public.get_discussion_feed('following')), 0, 'following starts empty');
insert into public.follows (profile_id, entity_id, entity_kind)
select member_id, group_id, 'group' from discussion_fixture;
select is(jsonb_array_length(public.get_discussion_feed('following')), 2, 'following includes accessible context posts');
select is(jsonb_array_length(public.get_discussion_feed('groups')), 2, 'groups feed contains member groups');
select is((select count(*) from public.guest_forms), 0::bigint, 'other hosts forms remain private');
select throws_ok($$select code_hash from public.guest_form_codes$$, '42501', null, 'code hashes cannot be read by clients');
select throws_ok($$select receipt_hash from public.guest_form_submissions$$, '42501', null, 'receipt hashes cannot be read by clients');

reset role;
insert into public.permissions (entity_table, entity_id, principal_type, principal_id, role, granted_by)
select 'documents', document_id, 'user', member_id, 'viewer', owner_id from discussion_fixture;
set local role authenticated;
select is((select count(*) from public.discussion_posts where id = (select scoped_post from discussion_fixture)), 1::bigint,
  'shared viewers can read resource discussions');
select throws_ok(format($$select public.reply_to_discussion(%L,'Read-only reply')$$, scoped_post), '42501', null,
  'viewer access alone does not allow replies') from discussion_fixture;
reset role;
update public.permissions set can_interact = true
where entity_id = (select document_id from discussion_fixture) and principal_id = (select member_id from discussion_fixture);
set local role authenticated;
select lives_ok(format($$select public.reply_to_discussion(%L,'Granted interaction')$$, scoped_post),
  'explicit interaction grants permit resource replies') from discussion_fixture;
reset role;
delete from public.permissions
where entity_id = (select document_id from discussion_fixture) and principal_id = (select member_id from discussion_fixture);
set local role authenticated;
select is((select count(*) from public.discussion_posts where id = (select scoped_post from discussion_fixture)), 0::bigint,
  'revoked resource access immediately hides discussions');

reset role;
select set_config('request.jwt.claim.sub', outsider_id::text, true) from discussion_fixture;
set local role authenticated;
select is((select count(*) from public.discussion_posts), 1::bigint, 'outsiders cannot read private group posts');
select throws_ok(format($$select public.reply_to_discussion(%L,'Denied')$$, group_post), '42501', null,
  'outsiders cannot interact with a private group') from discussion_fixture;
select lives_ok(format($$select public.reply_to_discussion(%L,'Public reply')$$, public_post),
  'signed-in users can reply to standalone public posts') from discussion_fixture;
select throws_ok(format($$select public.create_discussion('blog','Bad insert','Body','public',null,null,%L)$$, document_id),
  '42501', null, 'inserts require independent document access') from discussion_fixture;

reset role;
select set_config('request.jwt.claim.sub', owner_id::text, true) from discussion_fixture;
set local role authenticated;
select is((select count(*) from public.notifications where kind = 'discussion_reply'), 3::bigint,
  'post authors receive bounded reply notifications');
select lives_ok(format($$select public.update_discussion(%L,'lock')$$, group_post), 'author can lock discussion') from discussion_fixture;
select throws_ok(format($$select public.reply_to_discussion(%L,'Locked reply')$$, group_post), 'P0001', 'This discussion is locked',
  'locked discussions reject new replies') from discussion_fixture;
select lives_ok(format($$select public.update_discussion(%L,'unlock')$$, group_post), 'author can unlock discussion') from discussion_fixture;
select lives_ok(format($$select public.create_guest_form_code(%L,'shared','Given code','host-given-123',3,now()+interval '1 day')$$, form_id),
  'hosts can supply their own codes') from discussion_fixture;
select throws_ok(format($$select public.create_guest_form_code(%L,'shared','Duplicate','host-given-123',3,now()+interval '1 day')$$, form_id),
  'P0001', null, 'active codes must be unique within a form') from discussion_fixture;
select throws_ok(format($$select public.create_guest_form_code(%L,'shared','Short','short',3,now()+interval '1 day')$$, form_id),
  'P0001', null, 'host codes enforce minimum length') from discussion_fixture;
select throws_ok(format($$select public.create_guest_form_code(%L,'individual','Multi-use','another-code-123',2,now()+interval '1 day')$$, form_id),
  '23514', null, 'individual invitations cannot become shared multi-use codes') from discussion_fixture;
select throws_ok(format($$select public.create_guest_form_code(%L,'shared','Expired','expired-code-123',2,now()-interval '1 day')$$, form_id),
  'P0001', null, 'new codes must expire in the future') from discussion_fixture;
select throws_ok($$select public.create_guest_form('Bad fields','','[{"key":"x","label":"X","type":"text","required":true},{"key":"x","label":"Y","type":"text","required":true}]', repeat('3',64))$$,
  'P0001', null, 'form field keys must be unique');

reset role;
select set_config('request.jwt.claim.sub', '', true);
set local role anon;
select ok(public.resolve_guest_form(repeat('1',64)) is not null, 'guests can open a form using its bearer link');
select ok(public.resolve_guest_form(repeat('f',64)) is null, 'unknown form links expose nothing');
select throws_ok($$select id from public.guest_forms$$, '42501', null, 'guests cannot enumerate forms');
select throws_ok($$select public.get_discussion_feed('home')$$, '42501', null, 'guest capabilities do not grant social feed access');
select is(public.submit_guest_form(repeat('1',64),'wrong-code-123','Guest','{"message":"Hello"}',repeat('a',64))->>'status',
  '403', 'wrong codes are rejected');
select is(public.submit_guest_form(repeat('1',64),'expired-code-123','Guest','{"message":"Hello"}',repeat('a',64))->>'status',
  '403', 'expired codes are rejected');
select is(public.submit_guest_form(repeat('1',64),'revoked-code-123','Guest','{"message":"Hello"}',repeat('a',64))->>'status',
  '403', 'revoked codes are rejected');
select is(public.submit_guest_form(repeat('1',64),'invite-code-123','Guest','{}',repeat('a',64))->>'status',
  '400', 'required answers are validated');
select is(public.submit_guest_form(repeat('1',64),'invite-code-123','Guest','{"message":123}',repeat('a',64))->>'status',
  '400', 'non-string answers are rejected');
select is(public.submit_guest_form(repeat('1',64),'invite-code-123','Guest','{"message":"Hello","extra":"Bad"}',repeat('a',64))->>'status',
  '400', 'unknown answer keys are rejected');
select ok(public.submit_guest_form(repeat('1',64),'invite-code-123','Guest','{"message":"Hello"}',repeat('a',64)) ? 'id',
  'individual invitation permits one guest submission');
select is(public.get_guest_receipt(repeat('a',64))->>'verification_method', 'invitation_code',
  'invitation proof is not mislabeled as contact verification');
select ok(not (public.get_guest_receipt(repeat('a',64)) ? 'answers'), 'receipt capability exposes updates, not answer collections');
select is(public.submit_guest_form(repeat('1',64),'invite-code-123','Guest','{"message":"Again"}',repeat('b',64))->>'status',
  '403', 'individual invitations cannot be reused');
select ok(public.submit_guest_form(repeat('1',64),'shared-code-123','Guest 2','{"message":"Hello"}',repeat('b',64)) ? 'id',
  'shared code permits first submission');
select is(public.get_guest_receipt(repeat('b',64))->>'verification_method', 'shared_code', 'shared codes do not identify an individual');
select ok(public.submit_guest_form(repeat('1',64),'shared-code-123','Guest 3','{"message":"Hello"}',repeat('c',64)) ? 'id',
  'shared code permits second submission');
select is(public.submit_guest_form(repeat('1',64),'shared-code-123','Guest 4','{"message":"Hello"}',repeat('d',64))->>'status',
  '403', 'shared maximum uses is enforced');
select ok(public.get_guest_receipt(repeat('d',64)) is null, 'unknown receipts expose no submission');
select public.submit_guest_form(repeat('2',64),'wrong-code-123','Guest','{"message":"Hello"}',repeat('d',64))
  from generate_series(1,8);
select is(public.submit_guest_form(repeat('2',64),'wrong-code-123','Guest','{"message":"Hello"}',repeat('d',64))->>'status',
  '429', 'failed codes trigger a persistent cooldown');

reset role;
select is((select attempts from public.guest_form_attempts where form_id = (select throttle_form from discussion_fixture)), 8,
  'failed attempts survive rejected submissions');
select is((select uses from public.guest_form_codes where id = (select individual_code from discussion_fixture)), 1,
  'invalid answers do not consume invitation uses');
select ok((select code_hash <> 'invite-code-123' from public.guest_form_codes where id = (select individual_code from discussion_fixture)),
  'codes are stored hashed, not plaintext');
select set_config('request.jwt.claim.sub', owner_id::text, true) from discussion_fixture;
set local role authenticated;
select is((select count(*) from public.guest_form_submissions), 3::bigint, 'host can see their guest submissions');
select is((select count(*) from public.notifications where kind = 'guest_submission'), 3::bigint, 'host receives guest submission alerts');
select lives_ok(format($$select public.manage_guest_form(%L,'review',(select id from public.guest_form_submissions where display_name='Guest'),'Thanks')$$, form_id),
  'host can review and respond') from discussion_fixture;
select lives_ok(format($$select public.manage_guest_form(%L,'revoke',%L)$$, form_id, shared_code),
  'host can revoke codes') from discussion_fixture;
select lives_ok(format($$select public.manage_guest_form(%L,'close')$$, form_id), 'host can close forms') from discussion_fixture;
reset role;
select set_config('request.jwt.claim.sub', '', true);
set local role anon;
select is(public.get_guest_receipt(repeat('a',64))->>'host_response', 'Thanks', 'guest dashboard exposes only receipt-authorized host response');
select is(public.get_guest_receipt(repeat('a',64))->>'status', 'reviewed', 'guest can see review status');
select is(public.submit_guest_form(repeat('1',64),'host-given-123','Guest','{"message":"Hello"}',repeat('e',64))->>'status',
  '404', 'closed forms reject submissions');
reset role;
select * from finish();
rollback;
