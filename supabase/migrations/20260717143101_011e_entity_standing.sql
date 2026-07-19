-- ============================================================
-- ENTITY STANDING
-- Pure derived cache. Never edited manually.
-- Recomputed async via standing_refresh_jobs.
-- Scalar fields only — no jsonb blobs.
-- ============================================================
create table public.entity_standing (
  entity_id               uuid primary key
    references public.entities(id) on delete cascade,
  entity_kind             text not null,
  -- flag summary
  active_flag_count       int not null default 0,
  highest_flag_severity   int not null default 0,
  active_recognition_count int not null default 0,
  -- facilitation scores (denormalized from facilitation_display)
  reputation_score        numeric,
  behavior_score          numeric,
  reputation_tier         text,
  behavior_tier           text,
  -- example counts (populated in V2 when examples are built)
  verified_example_count  int not null default 0,
  has_contested_examples  bool not null default false,
  -- cache metadata
  last_computed_at        timestamptz not null default now()
);

create index idx_entity_standing_kind
  on public.entity_standing (entity_kind);
create index idx_entity_standing_reputation
  on public.entity_standing (reputation_tier)
  where reputation_tier is not null;

alter table public.entity_standing enable row level security;

-- standing is readable by anyone who can see the entity
create policy entity_standing_select on public.entity_standing
  for select using (
    private.has_access(entity_kind, entity_id, 'viewer')
  );

-- only the refresh worker writes to this table
create policy entity_standing_insert on public.entity_standing
  for insert with check (true);
create policy entity_standing_update on public.entity_standing
  for update using (true);
create policy entity_standing_delete on public.entity_standing
  for delete using (true);


-- ============================================================
-- STANDING REFRESH JOBS
-- Debounce queue: entity_id as PK means only one pending
-- refresh per entity at a time. Concurrent changes to the
-- same entity collapse into a single recomputation.
-- ============================================================
create table public.standing_refresh_jobs (
  entity_id  uuid primary key
    references public.entities(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.standing_refresh_jobs enable row level security;

create policy standing_refresh_no_client
  on public.standing_refresh_jobs
  for all using (false);


-- ============================================================
-- GET ENTITY STANDING
-- Computes full standing on demand.
-- Also called by the async worker after reading
-- standing_refresh_jobs.
-- ============================================================
create or replace function public.get_entity_standing(
  p_entity_id uuid
) returns public.entity_standing language plpgsql security definer
set search_path = '' as $$
declare
  v_standing  public.entity_standing;
  v_kind      text;
  v_owner_id  uuid;
begin
  select kind into v_kind
  from public.entities
  where id = p_entity_id;

  if v_kind is null then return null; end if;

  v_standing.entity_id   := p_entity_id;
  v_standing.entity_kind := v_kind;

  -- active flag count and highest severity
  select
    count(*) filter (where status = 'active'),
    coalesce(max(efd.severity) filter (where ef.status = 'active'), 0)
  into
    v_standing.active_flag_count,
    v_standing.highest_flag_severity
  from public.entity_flags ef
  join public.entity_flag_definitions efd
    on efd.id = ef.flag_definition_id
  where ef.entity_id = p_entity_id;

  -- active recognition count
  select count(*)
  into v_standing.active_recognition_count
  from public.entity_recognition_tags
  where entity_id = p_entity_id
    and status    = 'active';

  -- facilitation scores from owner
  -- resolve owner_id based on entity kind
  case v_kind
    when 'document' then
      select owner_id into v_owner_id
      from public.documents where id = p_entity_id;
    when 'folder' then
      select owner_id into v_owner_id
      from public.folders where id = p_entity_id;
    when 'profile' then
      v_owner_id := p_entity_id;
    when 'group' then
      select owner_id into v_owner_id
      from public.groups where id = p_entity_id;
    when 'calendar' then
      select owner_id into v_owner_id
      from public.calendars where id = p_entity_id;
    else
      v_owner_id := null;
  end case;

  if v_owner_id is not null then
    select
      fd.reputation_score,
      fd.behavior_score,
      fd.reputation_tier,
      fd.behavior_tier
    into
      v_standing.reputation_score,
      v_standing.behavior_score,
      v_standing.reputation_tier,
      v_standing.behavior_tier
    from public.facilitation_display fd
    where fd.profile_id = v_owner_id;
  end if;

  v_standing.last_computed_at := now();

  return v_standing;
end;
$$;


-- ============================================================
-- REFRESH ENTITY STANDING
-- Queues an async refresh rather than computing inline.
-- Called by triggers on entity_flags, recognition_tags.
-- The debounce pattern (entity_id PK) means rapid changes
-- to the same entity produce one recomputation, not many.
-- ============================================================
create or replace function private.queue_standing_refresh()
returns trigger language plpgsql security definer
set search_path = '' as $$
declare
  v_entity_id uuid := coalesce(
    new.entity_id, old.entity_id
  );
begin
  insert into public.standing_refresh_jobs (entity_id)
  values (v_entity_id)
  on conflict (entity_id) do update
    set created_at = now();

  return coalesce(new, old);
end;
$$;

create trigger trg_queue_standing_refresh_flags
  after insert or update or delete on public.entity_flags
  for each row execute function private.queue_standing_refresh();

create trigger trg_queue_standing_refresh_recognition
  after insert or update or delete on public.entity_recognition_tags
  for each row execute function private.queue_standing_refresh();


-- ============================================================
-- PROCESS STANDING REFRESH JOBS
-- Called by the scheduled worker.
-- Processes up to batch_size jobs per invocation.
-- ============================================================
create or replace function private.process_standing_refresh_jobs(
  p_batch_size int default 50
) returns int language plpgsql security definer
set search_path = '' as $$
declare
  v_job       record;
  v_standing  public.entity_standing;
  v_count     int := 0;
begin
  for v_job in
    select entity_id
    from public.standing_refresh_jobs
    order by created_at asc
    limit p_batch_size
    for update skip locked
  loop
    -- compute fresh standing
    v_standing := public.get_entity_standing(v_job.entity_id);

    if v_standing is not null then
      insert into public.entity_standing (
        entity_id, entity_kind,
        active_flag_count, highest_flag_severity,
        active_recognition_count,
        reputation_score, behavior_score,
        reputation_tier, behavior_tier,
        last_computed_at
      ) values (
        v_standing.entity_id,
        v_standing.entity_kind,
        v_standing.active_flag_count,
        v_standing.highest_flag_severity,
        v_standing.active_recognition_count,
        v_standing.reputation_score,
        v_standing.behavior_score,
        v_standing.reputation_tier,
        v_standing.behavior_tier,
        now()
      )
      on conflict (entity_id) do update set
        active_flag_count       = excluded.active_flag_count,
        highest_flag_severity   = excluded.highest_flag_severity,
        active_recognition_count = excluded.active_recognition_count,
        reputation_score        = excluded.reputation_score,
        behavior_score          = excluded.behavior_score,
        reputation_tier         = excluded.reputation_tier,
        behavior_tier           = excluded.behavior_tier,
        last_computed_at        = excluded.last_computed_at;
    end if;

    -- remove the processed job
    delete from public.standing_refresh_jobs
    where entity_id = v_job.entity_id;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- schedule the standing refresh worker every 5 minutes
insert into public.scheduled_tasks (
  kind, rrule, next_run_at, payload
) values (
  'process_standing_refresh',
  'FREQ=MINUTELY;INTERVAL=5',
  now() + interval '5 minutes',
  jsonb_build_object('batch_size', 50)
);


-- ============================================================
-- GET ENTITY RULES INDEX
-- Returns all facilitation rules that apply to an entity.
-- Used for "what rules apply here?" UI surface.
-- Ordered by specificity: platform first, then community.
-- ============================================================
create or replace function public.get_entity_rules_index(
  p_entity_id   uuid,
  p_entity_kind text
) returns table (
  rule_id      uuid,
  rule_set_id  uuid,
  rule_title   text,
  dimension    text,
  score_kind   text,
  base_score   numeric,
  authority    text,
  scope        text,
  enforcement  text,
  status       text,
  is_platform  bool
) language sql security definer
set search_path = '' as $$
  select
    fr.id          as rule_id,
    fr.rule_set_id,
    fr.title       as rule_title,
    fr.dimension,
    fr.score_kind,
    fr.base_score,
    frs.authority,
    frs.scope,
    frs.enforcement_kind as enforcement,
    fr.status,
    fr.is_platform_defined as is_platform
  from public.facilitation_rules fr
  join public.facilitation_rule_sets frs
    on frs.id = fr.rule_set_id
  where fr.status     = 'active'
    and frs.is_active = true
    and (
      -- global rules apply to everything
      frs.scope = 'global'
    )
  order by
    -- platform rules first
    case frs.authority
      when 'platform'  then 1
      when 'community' then 2
      when 'personal'  then 3
      else 4
    end,
    fr.dimension,
    fr.title;
$$;


-- ============================================================
-- SYNC FACILITATION TIER TO ENTITY STANDING
-- When a profile's tier changes, queue a standing refresh
-- for that profile's entity so standing stays current.
-- ============================================================
create or replace function private.queue_standing_on_tier_change()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if new.reputation_tier is distinct from old.reputation_tier
    or new.behavior_tier is distinct from old.behavior_tier
  then
    insert into public.standing_refresh_jobs (entity_id)
    values (new.id)
    on conflict (entity_id) do update
      set created_at = now();
  end if;
  return new;
end;
$$;

create trigger trg_queue_standing_on_tier_change
  after update on public.profiles
  for each row execute function private.queue_standing_on_tier_change();


-- ============================================================
-- GRANTS
-- ============================================================
grant usage on schema public to anon, authenticated;

grant select on public.entity_standing to anon, authenticated;
grant select on public.standing_refresh_jobs to authenticated;

grant execute on function public.get_entity_standing(uuid)
  to authenticated;
grant execute on function public.get_entity_rules_index(uuid, text)
  to authenticated;
grant execute on function private.process_standing_refresh_jobs(int)
  to authenticated;