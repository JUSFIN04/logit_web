create or replace function private.create_user_defaults()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  insert into public.folders (
    name, owner_id, visibility
  ) values (
    'My Documents',
    new.id,
    'private'
  );

  insert into public.calendars (
    name, owner_id, visibility, color
  ) values (
    'My Calendar',
    new.id,
    'private',
    '#3b82f6'
  );

  return new;
end;
$$;