begin;
do $$
declare
  v_owner uuid := gen_random_uuid();
  v_document uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, raw_user_meta_data)
  values (v_owner, '00000000-0000-0000-0000-000000000000', 'authenticated',
    'authenticated', jsonb_build_object('username', 'blocks_' || replace(v_owner::text, '-', '')));
  insert into public.documents (id, title, owner_id) values (v_document, 'Block test', v_owner);
  insert into public.document_items (document_id, owner_id, type, content)
  values
    (v_document, v_owner, 'timeline', '{"title":"Roadmap","events":[{"date":"2026-01-01","title":"Start","description":"Details"}]}'),
    (v_document, v_owner, 'contract', '{"title":"Draft","parties":"A and B","terms":"Terms","signers":["A"]}');
  if (select count(*) from public.document_items where document_id = v_document and type in ('timeline', 'contract')) <> 2 then
    raise exception 'Timeline and contract blocks were not persisted';
  end if;
end;
$$;
select 'structured block assertions passed' as result;
rollback;
