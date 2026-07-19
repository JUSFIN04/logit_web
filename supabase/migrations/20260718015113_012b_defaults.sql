-- ============================================================
-- DEFAULT FOLDER AND CALENDAR ON SIGNUP
-- Every new profile gets:
--   "My Documents" folder (private, holds unspecified docs)
--   "My Calendar"   (private, the catch-all calendar)
-- ============================================================
create or replace function private.create_user_defaults()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  -- default folder
  insert into public.folders (
    name, owner_id, visibility
  ) values (
    'My Documents',
    new.id,
    'private'
  );

  -- default calendar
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

create trigger trg_create_user_defaults
  after insert on public.profiles
  for each row execute function private.create_user_defaults();


-- ============================================================
-- BACKFILL: create defaults for any existing profiles
-- that were created before this migration
-- ============================================================
do $$
declare
  v_profile record;
begin
  for v_profile in
    select p.id
    from public.profiles p
    where not exists (
      select 1 from public.folders f
      where f.owner_id    = p.id
        and f.name        = 'My Documents'
        and f.deleted_at  is null
    )
  loop
      insert into public.folders (name, owner_id, visibility)
      values ('My Documents', v_profile.id, 'private');

    -- only create calendar if one doesn't exist either
    if not exists (
      select 1 from public.calendars c
      where c.owner_id   = v_profile.id
        and c.name       = 'My Calendar'
        and c.deleted_at is null
    ) then
      insert into public.calendars (name, owner_id, visibility, color)
      values ('My Calendar', v_profile.id, 'private', '#3b82f6');
    end if;
  end loop;
end;
$$;


-- ============================================================
-- COMBINED CALENDAR VIEW
-- Shows all events across all calendars the user can see
-- Useful for the "all calendars" dashboard view
-- ============================================================
create or replace function public.get_all_my_events(
  p_from timestamptz default now(),
  p_to   timestamptz default now() + interval '30 days'
) returns table (
  event_id     uuid,
  calendar_id  uuid,
  calendar_name text,
  calendar_color text,
  title        text,
  description  text,
  location     text,
  starts_at    timestamptz,
  ends_at      timestamptz,
  is_all_day   bool,
  status       text
) language sql security definer
set search_path = '' as $$
  select
    ce.id,
    c.id,
    c.name,
    c.color,
    ce.title,
    ce.description,
    ce.location,
    ce.starts_at,
    ce.ends_at,
    ce.is_all_day,
    ce.status
  from public.calendar_events ce
  join public.calendars c on c.id = ce.calendar_id
  where ce.deleted_at  is null
    and c.deleted_at   is null
    and ce.starts_at  >= p_from
    and ce.starts_at  <= p_to
    and (
      c.owner_id = auth.uid()
      or private.has_access('calendars', c.id, 'viewer')
    )
  order by ce.starts_at asc;
$$;

grant execute on function public.get_all_my_events(timestamptz, timestamptz)
  to authenticated;