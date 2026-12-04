-- ============================================================
-- RECURRING DOCUMENT SCHEDULES
-- A template + RRULE = automatically creates new documents
-- on each occurrence. Useful for: weekly meeting notes,
-- monthly reviews, daily journals, shift handovers.
-- ============================================================
create table public.recurring_document_schedules (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null references public.profiles(id) on delete cascade,
  template_id     uuid not null references public.templates(id),
  title_pattern   text not null,
                            -- supports {date} {week} {month} placeholders
  folder_id       uuid references public.folders(id) on delete set null,
  rrule           text not null,
  next_run_at     timestamptz not null,
  last_run_at     timestamptz,
  status          text not null default 'active'
    check (status in ('active','paused','cancelled')),
  max_occurrences int,
  occurrence_count int not null default 0,
  created_at      timestamptz not null default now()
);

create index idx_recurring_docs_due
  on public.recurring_document_schedules (next_run_at)
  where status = 'active';

alter table public.recurring_document_schedules enable row level security;

create policy recurring_docs_select on public.recurring_document_schedules
  for select using (owner_id = auth.uid());
create policy recurring_docs_insert on public.recurring_document_schedules
  for insert with check (owner_id = auth.uid());
create policy recurring_docs_update on public.recurring_document_schedules
  for update using (owner_id = auth.uid());
create policy recurring_docs_delete on public.recurring_document_schedules
  for delete using (owner_id = auth.uid());


-- ============================================================
-- RECURRING EVENT SCHEDULES
-- Creates calendar events on each RRULE occurrence.
-- The simplest form: title + calendar + RRULE.
-- ============================================================
create table public.recurring_event_schedules (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null references public.profiles(id) on delete cascade,
  calendar_id     uuid not null references public.calendars(id) on delete cascade,
  title           text not null,
  description     text,
  location        text,
  duration_minutes int not null default 60,
  rrule           text not null,
  next_run_at     timestamptz not null,
  last_run_at     timestamptz,
  status          text not null default 'active'
    check (status in ('active','paused','cancelled')),
  max_occurrences int,
  occurrence_count int not null default 0,
  -- link a recurring_document_schedule to auto-attach notes
  document_schedule_id uuid
    references public.recurring_document_schedules(id),
  created_at      timestamptz not null default now()
);

create index idx_recurring_events_due
  on public.recurring_event_schedules (next_run_at)
  where status = 'active';

alter table public.recurring_event_schedules enable row level security;

create policy recurring_events_select on public.recurring_event_schedules
  for select using (owner_id = auth.uid());
create policy recurring_events_insert on public.recurring_event_schedules
  for insert with check (owner_id = auth.uid());
create policy recurring_events_update on public.recurring_event_schedules
  for update using (owner_id = auth.uid());
create policy recurring_events_delete on public.recurring_event_schedules
  for delete using (owner_id = auth.uid());


-- ============================================================
-- RECURRING FORM SCHEDULES
-- Sends a form to a list of profiles on each occurrence.
-- Useful for: weekly standup, monthly 1:1 questions, etc.
-- ============================================================
create table public.recurring_form_schedules (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null references public.profiles(id) on delete cascade,
  title           text not null,
  description     text,
  -- the document that acts as the form template
  template_id     uuid references public.templates(id),
  -- who receives it (list of profile IDs or a group)
  recipient_profile_ids uuid[],
  recipient_group_id    uuid references public.groups(id),
  rrule           text not null,
  next_run_at     timestamptz not null,
  last_run_at     timestamptz,
  status          text not null default 'active'
    check (status in ('active','paused','cancelled')),
  max_occurrences int,
  occurrence_count int not null default 0,
  created_at      timestamptz not null default now()
);

create index idx_recurring_forms_due
  on public.recurring_form_schedules (next_run_at)
  where status = 'active';

alter table public.recurring_form_schedules enable row level security;

create policy recurring_forms_select on public.recurring_form_schedules
  for select using (owner_id = auth.uid());
create policy recurring_forms_insert on public.recurring_form_schedules
  for insert with check (owner_id = auth.uid());
create policy recurring_forms_update on public.recurring_form_schedules
  for update using (owner_id = auth.uid());
create policy recurring_forms_delete on public.recurring_form_schedules
  for delete using (owner_id = auth.uid());


-- ============================================================
-- PROCESS RECURRING SCHEDULES
-- Called by the scheduler job every 15 minutes.
-- Creates the document/event/form instances due.
-- ============================================================
create or replace function private.process_recurring_schedules()
returns int language plpgsql security definer
set search_path = '' as $$
declare
  v_sched   record;
  v_title   text;
  v_doc_id  uuid;
  v_count   int := 0;
begin
  -- process recurring documents
  for v_sched in
    select * from public.recurring_document_schedules
    where status     = 'active'
      and next_run_at <= now()
      and (max_occurrences is null
           or occurrence_count < max_occurrences)
  loop
    -- build title from pattern
    v_title := replace(v_sched.title_pattern, '{date}',
      to_char(now(), 'YYYY-MM-DD'));
    v_title := replace(v_title, '{week}',
      'Week ' || to_char(now(), 'IW IYYY'));
    v_title := replace(v_title, '{month}',
      to_char(now(), 'Month YYYY'));

    -- fork the template
    v_doc_id := public.fork_template(
      v_sched.template_id, v_title, v_sched.folder_id
    );

    -- update schedule
    update public.recurring_document_schedules
    set
      last_run_at      = now(),
      occurrence_count = occurrence_count + 1,
      -- simple next: add the period (full RRULE parsing is in app layer)
      next_run_at      = case
        when rrule ilike '%FREQ=DAILY%'   then next_run_at + interval '1 day'
        when rrule ilike '%FREQ=WEEKLY%'  then next_run_at + interval '1 week'
        when rrule ilike '%FREQ=MONTHLY%' then next_run_at + interval '1 month'
        else null  -- unknown frequency: pause
      end,
      status = case
        when next_run_at is null then 'paused'
        when max_occurrences is not null
             and occurrence_count + 1 >= max_occurrences then 'cancelled'
        else 'active'
      end
    where id = v_sched.id;

    v_count := v_count + 1;
  end loop;

  -- process recurring events
  for v_sched in
    select * from public.recurring_event_schedules
    where status     = 'active'
      and next_run_at <= now()
      and (max_occurrences is null
           or occurrence_count < max_occurrences)
  loop
    -- create the calendar event
    declare v_event_entity uuid := gen_random_uuid();
    begin
      insert into public.entities (id, kind)
      values (v_event_entity, 'calendar_event');

      insert into public.calendar_events (
        id, calendar_id, owner_id, title,
        description, location,
        starts_at, ends_at, status
      ) values (
        v_event_entity,
        v_sched.calendar_id,
        v_sched.owner_id,
        v_sched.title,
        v_sched.description,
        v_sched.location,
        v_sched.next_run_at,
        v_sched.next_run_at + (v_sched.duration_minutes || ' minutes')::interval,
        'confirmed'
      );
    end;

    update public.recurring_event_schedules
    set
      last_run_at      = now(),
      occurrence_count = occurrence_count + 1,
      next_run_at      = case
        when rrule ilike '%FREQ=DAILY%'   then next_run_at + interval '1 day'
        when rrule ilike '%FREQ=WEEKLY%'  then next_run_at + interval '1 week'
        when rrule ilike '%FREQ=MONTHLY%' then next_run_at + interval '1 month'
        else null
      end,
      status = case
        when next_run_at is null then 'paused'
        when max_occurrences is not null
             and occurrence_count + 1 >= max_occurrences then 'cancelled'
        else 'active'
      end
    where id = v_sched.id;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- schedule recurring processor every 15 minutes
insert into public.scheduled_tasks (
  kind, rrule, next_run_at, payload
) values (
  'process_recurring_schedules',
  'FREQ=MINUTELY;INTERVAL=15',
  now() + interval '15 minutes',
  '{}'
);

grant select on public.recurring_document_schedules to authenticated;
grant insert, update, delete on public.recurring_document_schedules to authenticated;
grant select on public.recurring_event_schedules to authenticated;
grant insert, update, delete on public.recurring_event_schedules to authenticated;
grant select on public.recurring_form_schedules to authenticated;
grant insert, update, delete on public.recurring_form_schedules to authenticated;