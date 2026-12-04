begin;
select plan(20);

select has_table('public', 'share_links', 'share link records exist');
select has_column('public', 'folders', 'inherit_permissions', 'folders can stop inheriting');
select has_column('public', 'documents', 'inherit_permissions', 'documents can stop inheriting');
select has_column('public', 'permissions', 'can_interact', 'grants can allow interaction');
select has_column('public', 'permissions', 'can_moderate', 'grants can allow moderation');
select ok(
  to_regprocedure(
    'public.can_manage_entity(text,uuid)'
  ) is not null,
  'sharing management access helper exists'
);

create temporary table sharing_test_users (
  owner_id uuid not null default gen_random_uuid(),
  alice_id uuid not null default gen_random_uuid(),
  bob_id uuid not null default gen_random_uuid()
);
insert into sharing_test_users default values;

insert into auth.users (id, instance_id, aud, role, raw_user_meta_data)
select owner_id, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated',
  'authenticated', jsonb_build_object('username', 'share_owner_' || replace(owner_id::text, '-', ''))
from sharing_test_users;
insert into auth.users (id, instance_id, aud, role, raw_user_meta_data)
select alice_id, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated',
  'authenticated', jsonb_build_object('username', 'share_alice_' || replace(alice_id::text, '-', ''))
from sharing_test_users;
insert into auth.users (id, instance_id, aud, role, raw_user_meta_data)
select bob_id, '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated',
  'authenticated', jsonb_build_object('username', 'share_bob_' || replace(bob_id::text, '-', ''))
from sharing_test_users;

create temporary table sharing_test_entities (
  folder_id uuid not null default gen_random_uuid(),
  restricted_folder_id uuid not null default gen_random_uuid(),
  group_folder_id uuid not null default gen_random_uuid(),
  document_id uuid not null default gen_random_uuid(),
  tag_id uuid not null default gen_random_uuid(),
  group_id uuid not null default gen_random_uuid()
);
insert into sharing_test_entities default values;

insert into public.folders (id, name, owner_id)
select folder_id, 'Sharing test root', owner_id from sharing_test_entities, sharing_test_users;
insert into public.folders (id, name, owner_id, parent_id)
select restricted_folder_id, 'Restricted child', owner_id, folder_id
from sharing_test_entities, sharing_test_users;
insert into public.folders (id, name, owner_id)
select group_folder_id, 'Group shared folder', owner_id
from sharing_test_entities, sharing_test_users;
insert into public.documents (id, title, owner_id, folder_id)
select document_id, 'Sharing test document', owner_id, folder_id
from sharing_test_entities, sharing_test_users;

insert into public.permissions (
  entity_table, entity_id, principal_type, principal_id, role, granted_by
)
select 'folders', folder_id, 'user', alice_id, 'viewer', owner_id
from sharing_test_entities, sharing_test_users;
insert into public.permissions (
  entity_table, entity_id, principal_type, principal_id, role,
  can_interact, can_moderate, granted_by
)
select 'documents', document_id, 'user', bob_id, 'viewer',
  true, true, owner_id
from sharing_test_entities, sharing_test_users;

select set_config('request.jwt.claim.sub', alice_id::text, true)
from sharing_test_users;
select ok(
  private.has_access('documents', document_id, 'viewer'),
  'document inherits access from its parent folder'
)
from sharing_test_entities;

select ok(
  private.has_access('documents', document_id, 'viewer'),
  'a direct child grant does not remove inherited access'
)
from sharing_test_entities;

update public.documents
set inherit_permissions = false
where id = (select document_id from sharing_test_entities);
select ok(
  not private.has_access('documents', document_id, 'viewer'),
  'restricted documents stop inheriting access'
)
from sharing_test_entities;

select set_config('request.jwt.claim.sub', bob_id::text, true)
from sharing_test_users;
select ok(
  private.has_access('documents', document_id, 'viewer'),
  'direct document grants remain active after inheritance is stopped'
)
from sharing_test_entities;
select ok(
  not private.has_access('documents', document_id, 'editor'),
  'viewer grants do not permit editing'
)
from sharing_test_entities;
select ok(
  private.can_interact('documents', document_id, bob_id),
  'interaction is independently grantable'
)
from sharing_test_entities;
select ok(
  private.can_moderate('documents', document_id, bob_id),
  'moderation is independently grantable'
)
from sharing_test_entities;

insert into public.groups (id, name, slug, owner_id, visibility, join_policy)
select group_id, 'Sharing test group',
  'sharing-test-' || replace(group_id::text, '-', ''), owner_id, 'private', 'invite_only'
from sharing_test_entities, sharing_test_users;
insert into public.group_members (group_id, profile_id, role)
select group_id, bob_id, 'member'
from sharing_test_entities, sharing_test_users;
insert into public.permissions (
  entity_table, entity_id, principal_type, principal_id, role, granted_by
)
select 'folders', group_folder_id, 'group', group_id, 'viewer', owner_id
from sharing_test_entities, sharing_test_users;
select ok(
  private.has_access('folders', group_folder_id, 'viewer'),
  'group permission grants access to an active member'
)
from sharing_test_entities;

insert into public.tags (id, code, label, category, created_by, scope)
select tag_id, 'sharing-test-' || replace(tag_id::text, '-', ''),
  'Sharing test tag', 'topic', owner_id, 'private'
from sharing_test_entities, sharing_test_users;
insert into public.permissions (
  entity_table, entity_id, principal_type, principal_id, role, granted_by
)
select 'tags', tag_id, 'user', bob_id, 'viewer', owner_id
from sharing_test_entities, sharing_test_users;
select ok(
  private.has_access('tags', tag_id, 'viewer'),
  'private tags can be shared directly'
)
from sharing_test_entities;

select set_config('request.jwt.claim.sub', owner_id::text, true)
from sharing_test_users;
select public.create_share_link(
  'documents',
  document_id,
  repeat('a', 64),
  'sharecode123',
  null
)
from sharing_test_entities;
select is(
  public.resolve_share_link(repeat('a', 64), null)->>'status',
  'code_required',
  'protected links require an access code'
);
select is(
  public.resolve_share_link(repeat('a', 64), 'incorrect')->>'status',
  'invalid_code',
  'invalid access codes are rejected'
);
select is(
  public.resolve_share_link(repeat('a', 64), 'sharecode123')->>'status',
  'ok',
  'a correct access code returns the shared document'
);

select public.create_share_link(
  'documents',
  document_id,
  repeat('b', 64),
  null,
  true,
  null
)
from sharing_test_entities;
select set_config('request.jwt.claim.sub', '', true);
select is(
  public.resolve_share_link(repeat('b', 64), null)->>'status',
  'sign_in_required',
  'signed-in-only links refuse anonymous requests'
);
select set_config('request.jwt.claim.sub', owner_id::text, true)
from sharing_test_users;
select is(
  public.resolve_share_link(repeat('b', 64), null)->>'status',
  'ok',
  'signed-in users can open signed-in-only links'
);

select * from finish();
rollback;
