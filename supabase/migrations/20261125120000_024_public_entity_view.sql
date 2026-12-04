create or replace function public.get_public_entity(p_table text, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  if p_id is null or p_table is null or p_table not in ('documents', 'folders', 'calendars', 'tags') then
    return null;
  end if;

  case p_table
    when 'documents' then
      select jsonb_build_object(
        'type', 'document', 'id', d.id, 'title', d.title, 'description', d.description,
        'items', coalesce((
          select jsonb_agg(jsonb_build_object('type', item.type, 'content', item.content)
            order by item.order_key, item.created_at, item.id)
          from public.document_items item
          where item.document_id = d.id and item.deleted_at is null
        ), '[]'::jsonb)
      ) into v_result
      from public.documents d
      where d.id = p_id and d.deleted_at is null and d.visibility in ('public', 'unlisted');
    when 'folders' then
      select jsonb_build_object(
        'type', 'folder', 'id', f.id, 'title', f.name,
        'folders', coalesce((
          select jsonb_agg(jsonb_build_object('id', child.id, 'name', child.name)
            order by child.name, child.id)
          from public.folders child
          where child.parent_id = f.id and child.deleted_at is null
            and child.visibility = 'public'
        ), '[]'::jsonb),
        'documents', coalesce((
          select jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title, 'description', d.description)
            order by d.title, d.id)
          from public.documents d
          where d.folder_id = f.id and d.deleted_at is null
            and d.visibility = 'public'
        ), '[]'::jsonb)
      ) into v_result
      from public.folders f
      where f.id = p_id and f.deleted_at is null and f.visibility in ('public', 'unlisted');
    when 'calendars' then
      select jsonb_build_object(
        'type', 'calendar', 'id', c.id, 'title', c.name, 'description', c.description,
        'events', coalesce((
          select jsonb_agg(jsonb_build_object(
            'title', e.title, 'description', e.description, 'location', e.location,
            'starts_at', e.starts_at, 'ends_at', e.ends_at, 'is_all_day', e.is_all_day
          ) order by e.starts_at, e.id)
          from public.calendar_events e
          where e.calendar_id = c.id and e.deleted_at is null and e.status <> 'cancelled'
        ), '[]'::jsonb)
      ) into v_result
      from public.calendars c
      where c.id = p_id and c.deleted_at is null and c.visibility in ('public', 'unlisted');
    when 'tags' then
      select jsonb_build_object(
        'type', 'tag', 'id', t.id, 'title', t.label, 'description', t.description,
        'category', t.category, 'color', t.color
      ) into v_result
      from public.tags t
      where t.id = p_id and t.is_active and t.scope in ('global', 'personal')
        and t.visibility in ('public', 'unlisted');
  end case;
  return v_result;
end;
$$;

revoke all on function public.get_public_entity(text, uuid) from public;
grant execute on function public.get_public_entity(text, uuid) to anon, authenticated;

create or replace function public.get_public_tag_id(p_code text)
returns uuid language sql stable security definer set search_path = '' as $$
  select t.id from public.tags t
  where t.code = p_code and t.scope = 'global' and t.is_active
    and t.visibility in ('public', 'unlisted')
  limit 1
$$;
revoke all on function public.get_public_tag_id(text) from public;
grant execute on function public.get_public_tag_id(text) to anon, authenticated;
