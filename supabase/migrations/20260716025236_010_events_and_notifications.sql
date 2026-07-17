-- ============================================================
-- OBSERVABLE EVENTS
-- Append-only log of everything that happens on the platform.
-- Never updated, never deleted.
-- Drives notifications, activity feeds, and job dispatch.
-- ============================================================
create table public.event_kinds (
  code              text primary key,
  description       text not null,
  default_min_level public.notification_level not null default 'major'
);

insert into public.event_kinds (code, description, default_min_level) values
  ('comment_added', 'A comment or message was created', 'major'),
  ('mention', 'A user was mentioned', 'major'),
  ('reaction_added', 'A reaction was added', 'all'),
  ('resource_requested', 'A resource access request was submitted', 'major'),
  ('handoff_confirmed', 'A handoff or transfer was confirmed', 'major'),
  ('workflow_advanced', 'A workflow moved to the next state', 'major'),
  ('created', 'An entity was created', 'all'),
  ('deleted', 'An entity was deleted', 'major');

create table public.observable_events (
  id          uuid primary key default gen_random_uuid(),
  entity_kind text not null,
  entity_id   uuid references public.entities(id) on delete set null,
  event_kind  text not null references public.event_kinds(code),
  actor_id    uuid references public.profiles(id) on delete set null,
  -- schema versioning so workers can handle old payloads
  schema_version int  not null default 1,
  producer       text not null default 'platform'
    check (producer in ('platform','edge_function','worker','migration')),
  payload        jsonb not null default '{}',
  created_at     timestamptz not null default now()
);

-- no UPDATE or DELETE — append only
create index idx_events_entity
  on public.observable_events (entity_kind, entity_id)
  where entity_id is not null;
create index idx_events_actor
  on public.observable_events (actor_id, created_at desc)
  where actor_id is not null;
create index idx_events_kind
  on public.observable_events (event_kind, created_at desc);
create index idx_events_created
  on public.observable_events (created_at desc);

alter table public.observable_events enable row level security;

-- users can see events for entities they can access
-- or events where they are the actor
create policy events_select on public.observable_events
  for select using (
    actor_id = auth.uid()
    or (
      entity_id is not null
      and private.has_access(entity_kind, entity_id, 'viewer')
    )
  );

-- only the platform writes events (via security definer functions)
create policy events_insert on public.observable_events
  for insert with check (false);


-- ============================================================
-- EMIT EVENT HELPER
-- The only way to write to observable_events from app code.
-- Security definer so it bypasses the insert = false policy.
-- ============================================================
create or replace function public.emit_event(
  p_entity_kind  text,
  p_entity_id    uuid,
  p_event_kind   text,
  p_actor_id     uuid  default null,
  p_payload      jsonb default '{}'
) returns uuid language plpgsql security definer
set search_path = '' as $$
declare
  v_id uuid;
begin
  insert into public.observable_events (
    entity_kind, entity_id, event_kind,
    actor_id, payload
  ) values (
    p_entity_kind, p_entity_id, p_event_kind,
    coalesce(p_actor_id, auth.uid()),
    p_payload
  )
  returning id into v_id;

  return v_id;
end;
$$;


-- ============================================================
-- SUBSCRIPTIONS
-- What a user wants to be notified about.
-- Created automatically when a user follows an entity.
-- ============================================================
create table public.subscriptions (
  id              uuid primary key default gen_random_uuid(),
  profile_id      uuid not null
    references public.profiles(id) on delete cascade,
  entity_kind     text not null,
  entity_id       uuid not null
    references public.entities(id) on delete cascade,
  notification_level notification_level not null default 'major',
  -- optional: only notify for specific event kinds
  -- null = notify for all events at the given level
  event_filter    text[],
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (profile_id, entity_id)
);

create trigger trg_subscriptions_updated_at
  before update on public.subscriptions
  for each row execute function private.set_updated_at();

create index idx_subscriptions_entity
  on public.subscriptions (entity_kind, entity_id);
create index idx_subscriptions_profile
  on public.subscriptions (profile_id);

alter table public.subscriptions enable row level security;

create policy subscriptions_select on public.subscriptions
  for select using (profile_id = auth.uid());
create policy subscriptions_insert on public.subscriptions
  for insert with check (profile_id = auth.uid());
create policy subscriptions_update on public.subscriptions
  for update using (profile_id = auth.uid());
create policy subscriptions_delete on public.subscriptions
  for delete using (profile_id = auth.uid());


-- ============================================================
-- NOTIFICATION PREFERENCES
-- Per-user channel and quiet hours settings
-- ============================================================
create table public.notification_preferences (
  profile_id    uuid primary key
    references public.profiles(id) on delete cascade,
  -- which channels are enabled
  email_enabled bool not null default true,
  push_enabled  bool not null default true,
  in_app_enabled bool not null default true,
  -- quiet hours: no push/email between these times (user's local time)
  quiet_hours_start time,
  quiet_hours_end   time,
  timezone          text not null default 'UTC',
  -- minimum level for each channel
  email_min_level notification_level not null default 'major',
  push_min_level  notification_level not null default 'major',
  updated_at      timestamptz not null default now()
);

create trigger trg_notification_prefs_updated_at
  before update on public.notification_preferences
  for each row execute function private.set_updated_at();

alter table public.notification_preferences enable row level security;

create policy notif_prefs_select on public.notification_preferences
  for select using (profile_id = auth.uid());
create policy notif_prefs_insert on public.notification_preferences
  for insert with check (profile_id = auth.uid());
create policy notif_prefs_update on public.notification_preferences
  for update using (profile_id = auth.uid());


-- ============================================================
-- NOTIFICATIONS
-- One row per notification delivered to a specific user.
-- Created by the notification worker, not inline triggers.
-- ============================================================
create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null
    references public.profiles(id) on delete cascade,
  event_id    uuid
    references public.observable_events(id) on delete set null,
  kind        text not null,
  title       text not null,
  body        text,
  -- deep link: where to navigate when tapped
  link_url    text,
  -- grouping: bundle similar notifications together
  group_key   text,
  -- delivery state
  is_read     bool not null default false,
  read_at     timestamptz,
  -- push delivery
  push_sent_at      timestamptz,
  push_delivered_at timestamptz,
  -- priority for the job queue
  priority    int  not null default 5
    check (priority between 1 and 10),
  created_at  timestamptz not null default now()
);

create index idx_notifications_profile_unread
  on public.notifications (profile_id, created_at desc)
  where is_read = false;
create index idx_notifications_profile
  on public.notifications (profile_id, created_at desc);
create index idx_notifications_group
  on public.notifications (profile_id, group_key)
  where group_key is not null;

alter table public.notifications enable row level security;

create policy notifications_select on public.notifications
  for select using (profile_id = auth.uid());
create policy notifications_update on public.notifications
  for update using (profile_id = auth.uid());
-- insert handled by worker (service role), not client
create policy notifications_insert on public.notifications
  for insert with check (false);


-- ============================================================
-- DISPATCH TRIGGER
-- When an event is emitted, enqueue a notification job.
-- The job worker does the fan-out and delivery.
-- NEVER fan out inline here — that causes slow inserts.
-- ============================================================
create or replace function private.dispatch_notification_job()
returns trigger language plpgsql security definer
set search_path = '' as $$
declare
  v_priority int := 5;
begin
  -- immediate events get higher priority in the job queue
  if new.event_kind in (
    'comment_added',
    'mention',
    'reaction_added',
    'resource_requested',
    'handoff_confirmed',
    'workflow_advanced'
  ) then
    v_priority := 2;
  end if;

  perform private.enqueue_job(
    'deliver_notifications',
    jsonb_build_object(
      'event_id',    new.id,
      'event_kind',  new.event_kind,
      'entity_kind', new.entity_kind,
      'entity_id',   new.entity_id,
      'actor_id',    new.actor_id,
      'payload',     new.payload
    ),
    v_priority
  );

  return new;
end;
$$;

create trigger trg_dispatch_notification_job
  after insert on public.observable_events
  for each row execute function private.dispatch_notification_job();


-- ============================================================
-- EMIT EVENT ON MESSAGE SEND
-- When a message is inserted, emit a 'comment_added' event
-- so subscribers to the conversation get notified
-- ============================================================
create or replace function private.emit_message_event()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  perform public.emit_event(
    'conversation',
    new.conversation_id,
    'comment_added',
    new.sender_id,
    jsonb_build_object(
      'message_id', new.id,
      'preview',    left(new.content, 100)
    )
  );
  return new;
end;
$$;

create trigger trg_emit_message_event
  after insert on public.messages
  for each row execute function private.emit_message_event();


-- ============================================================
-- EMIT EVENT ON DOCUMENT CREATE
-- ============================================================
create or replace function private.emit_document_event()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if TG_OP = 'INSERT' then
    perform public.emit_event(
      'document', new.id, 'created', new.owner_id,
      jsonb_build_object('title', new.title)
    );
  elsif TG_OP = 'UPDATE'
    and old.deleted_at is null
    and new.deleted_at is not null then
    perform public.emit_event(
      'document', new.id, 'deleted', auth.uid(), '{}'
    );
  end if;
  return new;
end;
$$;

create trigger trg_emit_document_event
  after insert or update on public.documents
  for each row execute function private.emit_document_event();


-- ============================================================
-- HELPERS: notifications
-- ============================================================

-- mark a single notification read
create or replace function public.mark_notification_read(
  p_notification_id uuid
) returns void language sql security definer
set search_path = '' as $$
  update public.notifications
  set is_read = true, read_at = now()
  where id         = p_notification_id
    and profile_id = auth.uid();
$$;

-- mark all notifications read for current user
create or replace function public.mark_all_notifications_read()
returns void language sql security definer
set search_path = '' as $$
  update public.notifications
  set is_read = true, read_at = now()
  where profile_id = auth.uid()
    and is_read    = false;
$$;

-- unread count for the nav badge
create or replace function public.get_unread_notification_count()
returns int language sql security definer
set search_path = '' as $$
  select count(*)::int
  from public.notifications
  where profile_id = auth.uid()
    and is_read    = false;
$$;

-- auto-create notification preferences on signup
create or replace function private.create_notification_preferences()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  insert into public.notification_preferences (profile_id)
  values (new.id)
  on conflict do nothing;
  return new;
end;
$$;

create trigger trg_create_notification_preferences
  after insert on public.profiles
  for each row execute function private.create_notification_preferences();


-- ============================================================
-- GRANTS
-- ============================================================
grant usage on schema public to anon, authenticated;

grant select on public.event_kinds               to authenticated;
grant select on public.observable_events         to authenticated;
grant select on public.subscriptions             to authenticated;
grant insert, update, delete
  on public.subscriptions                        to authenticated;
grant select on public.notification_preferences  to authenticated;
grant insert, update
  on public.notification_preferences             to authenticated;
grant select, update on public.notifications     to authenticated;

grant execute on function public.emit_event(text, uuid, text, uuid, jsonb)
  to authenticated;
grant execute on function public.mark_notification_read(uuid)
  to authenticated;
grant execute on function public.mark_all_notifications_read()
  to authenticated;
grant execute on function public.get_unread_notification_count()
  to authenticated;