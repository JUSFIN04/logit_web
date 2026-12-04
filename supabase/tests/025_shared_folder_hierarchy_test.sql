begin;
do $$
declare
  v_owner uuid := gen_random_uuid();
  v_outer uuid := gen_random_uuid();
  v_root uuid := gen_random_uuid();
  v_child uuid := gen_random_uuid();
  v_grandchild uuid := gen_random_uuid();
  v_restricted uuid := gen_random_uuid();
  v_root_doc uuid := gen_random_uuid();
  v_child_doc uuid := gen_random_uuid();
  v_hidden_doc uuid := gen_random_uuid();
  v_hash text := repeat('a', 64);
  v_signin_hash text := repeat('b', 64);
  v_revoked_hash text := repeat('c', 64);
  v_expired_hash text := repeat('d', 64);
  v_document_hash text := repeat('e', 64);
  v_result jsonb;
begin
  insert into auth.users (id, instance_id, aud, role, raw_user_meta_data)
  values (v_owner, '00000000-0000-0000-0000-000000000000', 'authenticated',
    'authenticated', jsonb_build_object('username', 'hierarchy_' || replace(v_owner::text, '-', '')));
  insert into public.folders (id, name, owner_id)
  values (v_outer, 'Outer', v_owner);
  insert into public.folders (id, name, owner_id, parent_id, inherit_permissions)
  values (v_root, 'Root', v_owner, v_outer, true),
    (v_child, 'Child', v_owner, v_root, true),
    (v_grandchild, 'Grandchild', v_owner, v_child, true),
    (v_restricted, 'Restricted', v_owner, v_root, false);
  insert into public.documents (id, title, owner_id, folder_id, inherit_permissions)
  values (v_root_doc, 'Root document', v_owner, v_root, true),
    (v_child_doc, 'Child document', v_owner, v_child, true),
    (v_hidden_doc, 'Hidden document', v_owner, v_child, false);
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.create_share_link('folders', v_root, v_hash, 'secret123', false);
  perform public.create_share_link('folders', v_root, v_signin_hash, null, true);
  perform public.create_share_link('folders', v_root, v_revoked_hash);
  perform public.create_share_link('folders', v_root, v_expired_hash);
  perform public.create_share_link('documents', v_root_doc, v_document_hash);
  update public.share_links set revoked_at = now() where token_hash = v_revoked_hash;
  update public.share_links set expires_at = now() - interval '1 minute' where token_hash = v_expired_hash;
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';

  if public.resolve_share_link_hierarchy(v_signin_hash, null)->>'status' <> 'sign_in_required'
    or public.resolve_share_link_hierarchy(v_revoked_hash, null)->>'status' <> 'unavailable'
    or public.resolve_share_link_hierarchy(v_expired_hash, null)->>'status' <> 'unavailable' then
    raise exception 'Share availability enforcement failed';
  end if;
  if public.resolve_share_link_hierarchy(v_document_hash, null)
    is distinct from public.resolve_share_link(v_document_hash, null) then
    raise exception 'Non-folder share changed';
  end if;
  if public.resolve_share_link_hierarchy(v_hash, null)->>'status' <> 'code_required'
    or public.resolve_share_link_hierarchy(v_hash, 'wrong')->>'status' <> 'invalid_code' then
    raise exception 'Share code enforcement failed';
  end if;
  v_result := public.resolve_share_link_hierarchy(v_hash, 'secret123');
  if v_result->>'status' <> 'ok' then raise exception 'Valid share rejected'; end if;
  if jsonb_array_length(v_result->'content'->'folders') <> 3
    or jsonb_array_length(v_result->'content'->'documents') <> 2 then
    raise exception 'Unexpected shared folder or document count';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v_result->'content'->'folders') f
    where f->>'id' = v_grandchild::text and f->>'parent_id' = v_child::text
  ) or not exists (
    select 1 from jsonb_array_elements(v_result->'content'->'documents') d
    where d->>'id' = v_child_doc::text and d->>'folder_id' = v_child::text
  ) then raise exception 'Nested hierarchy is incorrect'; end if;
  if not exists (
    select 1 from jsonb_array_elements(v_result->'content'->'folders') f
    where f->>'id' = v_root::text and f->'parent_id' = 'null'::jsonb
  ) then raise exception 'Root parent should not be exposed'; end if;
  if exists (
    select 1 from jsonb_array_elements(v_result->'content'->'folders') f
    where f->>'id' = v_restricted::text
  ) or exists (
    select 1 from jsonb_array_elements(v_result->'content'->'documents') d
    where d->>'id' = v_hidden_doc::text
  ) then raise exception 'Inheritance-restricted content exposed'; end if;
end;
$$;
select 'shared hierarchy assertions passed' as result;
rollback;
