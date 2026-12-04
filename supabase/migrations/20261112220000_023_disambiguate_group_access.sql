create or replace function private.can_access_entity(
  p_kind text,
  p_id uuid,
  p_role public.acl_role default 'viewer'
) returns boolean language plpgsql stable security definer
set search_path = '' as $$
begin
  if auth.uid() is null or p_id is null then return false; end if;
  case p_kind
    when 'document' then return private.has_access('documents', p_id, p_role);
    when 'folder' then return private.has_access('folders', p_id, p_role);
    when 'calendar' then return private.has_access('calendars', p_id, p_role);
    when 'section' then return private.has_access('sections', p_id, p_role);
    when 'document_item' then return private.has_access('document_items', p_id, p_role);
    when 'calendar_event' then return private.has_access('calendar_events', p_id, p_role);
    when 'group' then
      return case when p_role = 'viewer'
        then private.is_group_member(p_id, auth.uid())
        else private.is_group_admin(p_id, auth.uid())
      end;
    else return false;
  end case;
end;
$$;
