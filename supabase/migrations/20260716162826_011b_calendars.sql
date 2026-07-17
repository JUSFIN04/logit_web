-- ============================================================
-- CALENDARS
-- Shareable entities — permissions apply directly.
-- Calendar events inherit from parent calendar.
-- ============================================================
create table public.calendars (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) > 0),
  description text,
  owner_id    uuid not null
    references public.profiles(id) on delete cascade,
  -- optionally scoped to a group
  group_id    uuid references public.groups(id) on delete cascade,
  visibility  visibility_level not null default 'private',
  color       text,                    -- hex color for UI display
  -- soft delete
  deleted_at  timestamptz,
  deleted_by  uuid references public.profiles(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger trg_calendars_updated_at
  before update on public.calendars
  for each row execute function private.set_updated_at();

create index idx_calendars_owner
  on public.calendars (owner_id)
  where deleted_at is null;
create index idx_calendars_group
  on public.calendars (group_id)
  where group_id is not null and deleted_at is null;


-- ============================================================
-- ENTITY TRIGGER for calendars
-- ============================================================
create or replace function private.entity_insert_calendar()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if new.id is null then
    insert into public.entities (id, kind)
    values (gen_random_uuid(), 'calendar')
    returning id into new.id;
  else
    insert into public.entities (id, kind)
    values (new.id, 'calendar');
  end if;
  return new;
end;
$$;

create trigger trg_entity_insert_calendar
  before insert on public.calendars
  for each row execute function private.entity_insert_calendar();


-- ============================================================
-- CALENDAR EVENTS
-- Inherit permissions from parent calendar.
-- NOT independently shareable — use calendar sharing.
-- ============================================================
create table public.calendar_events (
  id           uuid primary key default gen_random_uuid(),
  calendar_id  uuid not null
    references public.calendars(id) on delete cascade,
  owner_id     uuid not null
    references public.profiles(id) on delete cascade,
  title        text not null check (length(trim(title)) > 0),
  description  text,
  location     text,
  -- timing
  starts_at    timestamptz not null,
  ends_at      timestamptz,
  is_all_day   bool not null default false,
  -- recurrence
  rrule        text,                   -- iCal RRULE string
  -- status
  status       text not null default 'confirmed'
    check (status in ('confirmed','tentative','cancelled')),
  -- soft delete
  deleted_at   timestamptz,
  deleted_by   uuid references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create trigger trg_calendar_events_updated_at
  before update on public.calendar_events
  for each row execute function private.set_updated_at();

create index idx_calendar_events_calendar
  on public.calendar_events (calendar_id, starts_at)
  where deleted_at is null;
create index idx_calendar_events_range
  on public.calendar_events (starts_at, ends_at)
  where deleted_at is null;
create index idx_calendar_events_owner
  on public.calendar_events (owner_id)
  where deleted_at is null;


-- ============================================================
-- ENTITY TRIGGER for calendar events
-- ============================================================
create or replace function private.entity_insert_calendar_event()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if new.id is null then
    insert into public.entities (id, kind)
    values (gen_random_uuid(), 'calendar_event')
    returning id into new.id;
  else
    insert into public.entities (id, kind)
    values (new.id, 'calendar_event');
  end if;
  return new;
end;
$$;

create trigger trg_entity_insert_calendar_event
  before insert on public.calendar_events
  for each row execute function private.entity_insert_calendar_event();


-- ============================================================
-- RLS
-- ============================================================
alter table public.calendars enable row level security;
alter table public.calendar_events enable row level security;

-- calendars: full ACL via has_access
create policy calendars_select on public.calendars
  for select using (
    deleted_at is null
    and private.has_access('calendars', id, 'viewer')
  );
create policy calendars_insert on public.calendars
  for insert with check (owner_id = auth.uid());
create policy calendars_update on public.calendars
  for update using (
    private.has_access('calendars', id, 'editor')
  );
create policy calendars_delete on public.calendars
  for delete using (owner_id = auth.uid());

-- calendar events inherit from parent calendar
create policy calendar_events_select on public.calendar_events
  for select using (
    deleted_at is null
    and private.has_access('calendar_events', id, 'viewer')
  );
create policy calendar_events_insert on public.calendar_events
  for insert with check (
    owner_id = auth.uid()
    and private.has_access('calendars', calendar_id, 'editor')
  );
create policy calendar_events_update on public.calendar_events
  for update using (
    private.has_access('calendar_events', id, 'editor')
  );
create policy calendar_events_delete on public.calendar_events
  for delete using (
    owner_id = auth.uid()
    or private.has_access('calendars', calendar_id, 'admin')
  );


-- ============================================================
-- WIRE CALENDARS INTO has_access
-- Migration 007 removed calendars from has_access pending
-- this migration. Now add them back properly.
-- ============================================================
create or replace function private.has_access(
  p_table text,
  p_id    uuid,
  p_role  acl_role
) returns boolean language plpgsql security definer
set search_path = '' as $$
declare
  v_uid       uuid := auth.uid();
  v_parent_id uuid;
begin
  if v_uid is null then return false; end if;

  case p_table
    -- shareable entities: check directly
    when 'folders', 'documents', 'calendars' then
      return private._acl_check(p_table, p_id, p_role, v_uid);

    -- sections inherit from parent document
    when 'sections' then
      select document_id into v_parent_id
      from public.sections where id = p_id;
      if v_parent_id is null then return false; end if;
      return private._acl_check('documents', v_parent_id, p_role, v_uid);

    -- document items inherit from parent document
    when 'document_items' then
      select document_id into v_parent_id
      from public.document_items where id = p_id;
      if v_parent_id is null then return false; end if;
      return private._acl_check('documents', v_parent_id, p_role, v_uid);

    -- calendar events inherit from parent calendar
    when 'calendar_events' then
      select calendar_id into v_parent_id
      from public.calendar_events where id = p_id;
      if v_parent_id is null then return false; end if;
      return private._acl_check('calendars', v_parent_id, p_role, v_uid);

    else
      return false;
  end case;
end;
$$;


-- ============================================================
-- SEARCH TRIGGER for calendars
-- ============================================================
create or replace function private.sync_calendar_search()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if TG_OP = 'UPDATE' and new.deleted_at is not null then
    delete from public.search_index where entity_id = new.id;
    return new;
  end if;

  if TG_OP = 'DELETE' then
    delete from public.search_index where entity_id = old.id;
    return old;
  end if;

  insert into public.search_index
    (entity_id, entity_kind, owner_id, title, body, visibility)
  values (
    new.id, 'calendar', new.owner_id,
    new.name, new.description, new.visibility
  )
  on conflict (entity_id) do update set
    title      = excluded.title,
    body       = excluded.body,
    owner_id   = excluded.owner_id,
    visibility = excluded.visibility,
    updated_at = now();

  return new;
end;
$$;

create trigger trg_sync_calendar_search
  after insert or update or delete on public.calendars
  for each row execute function private.sync_calendar_search();


-- ============================================================
-- REMINDER SUPPORT
-- Lightweight reminders attached to calendar events.
-- Fires via scheduled_tasks → jobs → worker.
-- ============================================================
create table public.reminders (
  id              uuid primary key default gen_random_uuid(),
  profile_id      uuid not null
    references public.profiles(id) on delete cascade,
  calendar_event_id uuid
    references public.calendar_events(id) on delete cascade,
  -- or a free-standing reminder not tied to an event
  title           text not null,
  remind_at       timestamptz not null,
  -- recurrence
  rrule           text,
  -- delivery
  status          text not null default 'scheduled'
    check (status in ('scheduled','delivered','dismissed','cancelled')),
  delivered_at    timestamptz,
  -- escalation: if dismissed without action, re-remind
  escalation_count int not null default 0,
  max_escalations  int not null default 2,
  created_at      timestamptz not null default now()
);

create index idx_reminders_due
  on public.reminders (remind_at)
  where status = 'scheduled';
create index idx_reminders_profile
  on public.reminders (profile_id, status);

alter table public.reminders enable row level security;

create policy reminders_select on public.reminders
  for select using (profile_id = auth.uid());
create policy reminders_insert on public.reminders
  for insert with check (profile_id = auth.uid());
create policy reminders_update on public.reminders
  for update using (profile_id = auth.uid());
create policy reminders_delete on public.reminders
  for delete using (profile_id = auth.uid());

-- auto-schedule reminder when created
create or replace function private.schedule_reminder()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  insert into public.scheduled_tasks (
    kind,
    origin_entity_id,
    next_run_at,
    payload
  )
  select
    'deliver_reminder',
    ce.id,
    new.remind_at,
    jsonb_build_object(
      'reminder_id', new.id,
      'profile_id',  new.profile_id,
      'title',       new.title
    )
  from public.calendar_events ce
  where ce.id = new.calendar_event_id;

  return new;
end;
$$;

create trigger trg_schedule_reminder
  after insert on public.reminders
  for each row
  when (new.calendar_event_id is not null)
  execute function private.schedule_reminder();


-- ============================================================
-- GRANTS
-- ============================================================
grant usage on schema public to anon, authenticated;

grant select on public.calendars to anon, authenticated;
grant insert, update, delete on public.calendars to authenticated;

grant select on public.calendar_events to anon, authenticated;
grant insert, update, delete on public.calendar_events to authenticated;

grant select on public.reminders to authenticated;
grant insert, update, delete on public.reminders to authenticated;