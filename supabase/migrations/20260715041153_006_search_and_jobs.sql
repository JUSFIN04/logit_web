-- ============================================================
-- SEARCH INDEX
-- fts column updated by trigger (not generated) because
-- to_tsvector('english', ...) is not immutable
-- ============================================================
create table public.search_index (
  entity_id   uuid primary key
    references public.entities(id) on delete cascade,
  entity_kind text not null,
  owner_id    uuid references public.profiles(id) on delete cascade,
  title       text,
  body        text,
  tags        text[],
  visibility  visibility_level not null default 'private',
  fts         tsvector,
  updated_at  timestamptz not null default now()
);

create index idx_search_fts
  on public.search_index using gin(fts);
create index idx_search_kind
  on public.search_index (entity_kind, visibility);
create index idx_search_owner
  on public.search_index (owner_id);

alter table public.search_index enable row level security;

create policy search_select on public.search_index
  for select using (
    visibility in ('public', 'unlisted')
    or owner_id = auth.uid()
    or private.has_access(entity_kind, entity_id, 'viewer')
  );

create policy search_insert on public.search_index
  for insert with check (true);
create policy search_update on public.search_index
  for update using (true);
create policy search_delete on public.search_index
  for delete using (true);


-- ============================================================
-- FTS UPDATE TRIGGER
-- Title weighted A (highest), body B, tags C
-- ============================================================
create or replace function private.update_search_fts()
returns trigger language plpgsql as $$
begin
  new.fts :=
    setweight(
      to_tsvector('english', coalesce(new.title, '')), 'A'
    ) ||
    setweight(
      to_tsvector('english', coalesce(new.body, '')), 'B'
    ) ||
    setweight(
      to_tsvector('english',
        coalesce(array_to_string(new.tags, ' '), '')
      ), 'C'
    );
  return new;
end;
$$;

create trigger trg_update_search_fts
  before insert or update on public.search_index
  for each row execute function private.update_search_fts();


-- ============================================================
-- DOCUMENT SEARCH TRIGGER
-- ============================================================
create or replace function private.sync_document_search()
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
    (entity_id, entity_kind, owner_id, title, visibility)
  values
    (new.id, 'document', new.owner_id, new.title, new.visibility)
  on conflict (entity_id) do update set
    title      = excluded.title,
    owner_id   = excluded.owner_id,
    visibility = excluded.visibility,
    updated_at = now();

  return new;
end;
$$;

create trigger trg_sync_document_search
  after insert or update or delete on public.documents
  for each row execute function private.sync_document_search();


-- ============================================================
-- PROFILE SEARCH TRIGGER
-- ============================================================
create or replace function private.sync_profile_search()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if TG_OP = 'DELETE' then
    delete from public.search_index where entity_id = old.id;
    return old;
  end if;

  insert into public.search_index
    (entity_id, entity_kind, owner_id, title, body, visibility)
  values (
    new.id,
    'profile',
    new.id,
    coalesce(new.display_name, new.username),
    new.bio,
    new.visibility
  )
  on conflict (entity_id) do update set
    title      = excluded.title,
    body       = excluded.body,
    visibility = excluded.visibility,
    updated_at = now();

  return new;
end;
$$;

create trigger trg_sync_profile_search
  after insert or update or delete on public.profiles
  for each row execute function private.sync_profile_search();


-- ============================================================
-- SEARCH FUNCTION
-- ============================================================
create or replace function public.search_entities(
  p_query  text,
  p_kinds  text[]  default null,
  p_limit  int     default 20,
  p_offset int     default 0
) returns table (
  entity_id   uuid,
  entity_kind text,
  owner_id    uuid,
  title       text,
  body        text,
  visibility  visibility_level,
  rank        real
) language sql security definer
set search_path = '' as $$
  select
    si.entity_id,
    si.entity_kind,
    si.owner_id,
    si.title,
    si.body,
    si.visibility,
    ts_rank(si.fts, websearch_to_tsquery('english', p_query)) as rank
  from public.search_index si
  where si.fts @@ websearch_to_tsquery('english', p_query)
    and (p_kinds is null or si.entity_kind = any(p_kinds))
    and (
      si.visibility in ('public', 'unlisted')
      or si.owner_id = auth.uid()
      or private.has_access(si.entity_kind, si.entity_id, 'viewer')
    )
  order by rank desc
  limit  p_limit
  offset p_offset;
$$;


-- ============================================================
-- GENERIC JOB QUEUE
-- ============================================================
create table public.jobs (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null,
  payload      jsonb not null default '{}',
  status       text not null default 'pending'
    check (status in ('pending','claimed','completed','failed','cancelled')),
  priority     int not null default 5
    check (priority between 1 and 10),
  attempts     int not null default 0,
  max_attempts int not null default 3,
  visible_after timestamptz not null default now(),
  scheduled_at  timestamptz not null default now(),
  claimed_at    timestamptz,
  claimed_by    text,
  completed_at  timestamptz,
  failed_at     timestamptz,
  last_error    text,
  created_at    timestamptz not null default now()
);

create index idx_jobs_claimable
  on public.jobs (priority desc, visible_after, scheduled_at)
  where status = 'pending';

create index idx_jobs_kind_status
  on public.jobs (kind, status);

alter table public.jobs enable row level security;

create policy jobs_no_client_access on public.jobs
  for all using (false);


-- ============================================================
-- STALLED JOB RECLAIM
-- ============================================================
create or replace function private.reclaim_stalled_jobs()
returns int language plpgsql security definer
set search_path = '' as $$
declare
  v_timeout_minutes int;
  v_reclaimed       int;
begin
  select (value #>> '{}')::int
  into v_timeout_minutes
  from public.system_settings
  where key = 'job_stall_timeout_minutes';

  v_timeout_minutes := coalesce(v_timeout_minutes, 5);

  update public.jobs
  set
    status        = 'pending',
    claimed_at    = null,
    claimed_by    = null,
    attempts      = attempts + 1,
    visible_after = now() + (
      interval '1 minute' * power(2, attempts)
    )
  where status     = 'claimed'
    and claimed_at < now() - (v_timeout_minutes || ' minutes')::interval
    and attempts   < max_attempts;

  get diagnostics v_reclaimed = row_count;

  update public.jobs
  set
    status     = 'failed',
    failed_at  = now(),
    last_error = 'Max attempts (' || max_attempts || ') exceeded'
  where status   = 'claimed'
    and attempts >= max_attempts;

  return v_reclaimed;
end;
$$;


-- ============================================================
-- ENQUEUE HELPER
-- ============================================================
create or replace function private.enqueue_job(
  p_kind     text,
  p_payload  jsonb    default '{}',
  p_priority int      default 5,
  p_delay    interval default null
) returns uuid language sql security definer
set search_path = '' as $$
  insert into public.jobs (kind, payload, priority, visible_after)
  values (
    p_kind,
    p_payload,
    p_priority,
    case
      when p_delay is not null then now() + p_delay
      else now()
    end
  )
  returning id;
$$;


-- ============================================================
-- UNIFIED SCHEDULER
-- ============================================================
create table public.scheduled_tasks (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null,
  origin_entity_id uuid references public.entities(id) on delete cascade,
  rrule            text,
  next_run_at      timestamptz not null,
  last_run_at      timestamptz,
  payload          jsonb not null default '{}',
  status           text not null default 'active'
    check (status in ('active','paused','completed','cancelled')),
  max_occurrences  int,
  occurrence_count int not null default 0,
  created_at       timestamptz not null default now()
);

create index idx_scheduled_tasks_due
  on public.scheduled_tasks (next_run_at)
  where status = 'active';

alter table public.scheduled_tasks enable row level security;

create policy scheduled_tasks_no_client_access on public.scheduled_tasks
  for all using (false);


-- ============================================================
-- SEED: stalled job reclaim task
-- ============================================================
insert into public.scheduled_tasks (
  kind, rrule, next_run_at, payload
) values (
  'reclaim_stalled_jobs',
  'FREQ=MINUTELY;INTERVAL=5',
  now() + interval '5 minutes',
  '{}'
);


-- ============================================================
-- GRANTS
-- ============================================================
grant usage on schema public to anon, authenticated;

grant select on public.search_index    to anon, authenticated;
grant select on public.jobs            to authenticated;
grant select on public.scheduled_tasks to authenticated;

grant execute on function public.search_entities(text, text[], int, int)
  to anon, authenticated;
grant execute on function private.enqueue_job(text, jsonb, int, interval)
  to authenticated;