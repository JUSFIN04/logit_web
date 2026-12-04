create or replace function public.resolve_share_link_hierarchy(
  p_token_hash text,
  p_access_code text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
  v_content jsonb;
  v_folders jsonb;
  v_documents jsonb;
begin
  v_result := public.resolve_share_link(p_token_hash, p_access_code);
  if v_result->>'status' is distinct from 'ok'
    or v_result->'content'->>'type' is distinct from 'folder' then
    return v_result;
  end if;

  v_content := v_result->'content';
  with allowed as (
    select (entry->>'id')::uuid as id, (entry->>'depth')::integer as depth
    from jsonb_array_elements(v_content->'folders') entry
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', f.id, 'name', f.name, 'depth', allowed.depth,
    'parent_id', case when allowed.depth = 0 then null else f.parent_id end
  ) order by allowed.depth, f.name, f.id), '[]'::jsonb)
  into v_folders
  from allowed join public.folders f on f.id = allowed.id;

  with allowed as (
    select (entry->>'id')::uuid as id
    from jsonb_array_elements(v_content->'folders') entry
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id, 'folder_id', d.folder_id, 'title', d.title, 'description', d.description,
    'items', (
      select coalesce(jsonb_agg(jsonb_build_object('type', item.type, 'content', item.content)
        order by item.order_key), '[]'::jsonb)
      from public.document_items item
      where item.document_id = d.id and item.deleted_at is null
    )
  ) order by d.title, d.id), '[]'::jsonb)
  into v_documents
  from allowed join public.documents d on d.folder_id = allowed.id
  where d.deleted_at is null and d.inherit_permissions;

  return jsonb_set(v_result, '{content}', v_content || jsonb_build_object(
    'folders', v_folders, 'documents', v_documents
  ));
end;
$$;

revoke all on function public.resolve_share_link_hierarchy(text, text) from public;
grant execute on function public.resolve_share_link_hierarchy(text, text) to anon, authenticated;
