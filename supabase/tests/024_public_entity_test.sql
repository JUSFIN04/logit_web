begin;

do $$
declare
  v_owner uuid := gen_random_uuid();
  v_folder uuid := gen_random_uuid();
  v_public_child uuid := gen_random_uuid();
  v_unlisted_child uuid := gen_random_uuid();
  v_private_child uuid := gen_random_uuid();
  v_document uuid := gen_random_uuid();
  v_private_document uuid := gen_random_uuid();
  v_calendar uuid := gen_random_uuid();
  v_public_tag uuid := gen_random_uuid();
  v_local_tag uuid := gen_random_uuid();
  v_code text := 'public-test-' || replace(v_public_tag::text, '-', '');
  v_result jsonb;
begin
  insert into auth.users (id, instance_id, aud, role, raw_user_meta_data)
  values (v_owner, '00000000-0000-0000-0000-000000000000', 'authenticated',
    'authenticated', jsonb_build_object('username', 'public_' || replace(v_owner::text, '-', '')));
  insert into public.folders (id, name, owner_id, visibility)
  values (v_folder, 'Public root', v_owner, 'public');
  insert into public.folders (id, name, owner_id, parent_id, visibility)
  values (v_public_child, 'Public child', v_owner, v_folder, 'public'),
         (v_unlisted_child, 'Unlisted child', v_owner, v_folder, 'unlisted'),
         (v_private_child, 'Private child', v_owner, v_folder, 'private');
  insert into public.documents (id, title, owner_id, folder_id, visibility)
  values (v_document, 'Public document', v_owner, v_folder, 'public'),
         (v_private_document, 'Private document', v_owner, v_folder, 'private');
  insert into public.document_items (document_id, type, content, owner_id)
  values (v_document, 'text', '{"text":"Public content"}'::jsonb, v_owner),
         (v_private_document, 'text', '{"text":"Private content"}'::jsonb, v_owner);
  insert into public.calendars (id, name, owner_id, visibility)
  values (v_calendar, 'Unlisted calendar', v_owner, 'unlisted');
  insert into public.calendar_events (calendar_id, owner_id, title, starts_at, status)
  values (v_calendar, v_owner, 'Visible event', now(), 'confirmed'),
         (v_calendar, v_owner, 'Cancelled event', now(), 'cancelled');
  insert into public.tags (id, code, label, created_by, scope, visibility)
  values (v_public_tag, v_code, 'Public tag', v_owner, 'global', 'public');
  insert into public.tags (id, code, label, created_by, scope, scope_entity_id, scope_entity_kind, visibility)
  values (v_local_tag, 'local-test-' || replace(v_local_tag::text, '-', ''), 'Local tag',
    v_owner, 'local', v_private_document, 'document', 'public');

  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
  v_result := public.get_public_entity('folders', v_folder);
  if jsonb_array_length(v_result->'folders') <> 1
      or v_result->'folders'->0->>'id' <> v_public_child::text
      or jsonb_array_length(v_result->'documents') <> 1
      or v_result->'documents'->0->>'id' <> v_document::text then
    raise exception 'Public folder exposed private children or omitted public children';
  end if;
  if public.get_public_entity('documents', v_private_document) is not null
      or public.get_public_entity('folders', v_private_child) is not null
      or public.get_public_entity('tags', v_local_tag) is not null then
    raise exception 'Private item or local tag was exposed';
  end if;
  if public.get_public_entity('documents', v_document)->>'title' <> 'Public document'
      or public.get_public_entity('folders', v_unlisted_child)->>'title' <> 'Unlisted child'
      or public.get_public_entity('calendars', v_calendar)->>'title' <> 'Unlisted calendar'
      or public.get_public_entity('tags', v_public_tag)->>'title' <> 'Public tag'
      or public.get_public_tag_id(v_code) <> v_public_tag then
    raise exception 'Public or unlisted item was unavailable';
  end if;
  if public.get_public_entity('documents', v_document)->'items'->0->'content'->>'text' <> 'Public content'
      or jsonb_array_length(public.get_public_entity('calendars', v_calendar)->'events') <> 1
      or public.get_public_entity('calendars', v_calendar)->'events'->0->>'title' <> 'Visible event' then
    raise exception 'Document content or calendar event filtering was incorrect';
  end if;
  if public.get_public_entity('groups', v_folder) is not null then
    raise exception 'Unsupported entity was exposed';
  end if;
  if public.get_public_entity(null, v_folder) is not null
      or public.get_public_entity('documents', gen_random_uuid()) is not null
      or public.get_public_tag_id('unknown-code') is not null then
    raise exception 'Invalid or missing entity was exposed';
  end if;
end;
$$;
select 'anonymous access assertions passed' as result;
rollback;
