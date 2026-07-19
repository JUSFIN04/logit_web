-- ============================================================
-- ENTITY FLAG DEFINITIONS
-- Seeded vocabulary of flag types.
-- severity null = positive recognition tag (not a concern flag)
-- ============================================================
create table public.entity_flag_definitions (
  id                    uuid primary key default gen_random_uuid(),
  code                  text not null unique,
  label                 text not null,
  description           text,
  applicable_by         text not null default 'community'
    check (applicable_by in (
      'platform','moderator','community','automated'
    )),
  applicable_entity_kinds text[],      -- null = all kinds
  severity              int check (severity between 1 and 5),
                                        -- null = positive tag
  visibility_impact     text check (visibility_impact in (
    'none','label','deprioritize','restrict','hide'
  )),
  requires_evidence     bool not null default true,
  auto_expires_days     int,
  icon                  text,
  color                 text,
  is_active             bool not null default true,
  created_at            timestamptz not null default now()
);

-- concern flags (severity 1-5)
insert into public.entity_flag_definitions (
  code, label, applicable_by, severity,
  visibility_impact, requires_evidence, color
) values
  ('citation-needed',       'Citation Needed',
   'community', 1, 'label',         false, '#f59e0b'),
  ('unverified-claims',     'Unverified Claims',
   'community', 2, 'label',         false, '#f97316'),
  ('contested-neutrality',  'Contested Neutrality',
   'community', 2, 'label',         false, '#8b5cf6'),
  ('outdated-content',      'Outdated Content',
   'community', 1, 'label',         false, '#6b7280'),
  ('pending-review',        'Pending Review',
   'moderator', 3, 'restrict',      true,  '#3b82f6'),
  ('pattern-harassment',    'Pattern of Harassment',
   'moderator', 5, 'hide',          true,  '#ef4444'),
  ('misinformation',        'Misinformation',
   'moderator', 4, 'deprioritize',  true,  '#ef4444'),
  ('spam',                  'Spam',
   'automated', 3, 'deprioritize',  false, '#f97316'),
  ('age-restricted',        'Age Restricted',
   'platform',  3, 'restrict',      false, '#8b5cf6'),
  ('participation-lapsed',  'Participation Lapsed',
   'automated', 2, 'label',         false, '#6b7280');

-- positive recognition tags (no severity)
insert into public.entity_flag_definitions (
  code, label, applicable_by,
  visibility_impact, requires_evidence, color
) values
  ('well-cited',          'Well Cited',
   'community', 'none', false, '#10b981'),
  ('community-verified',  'Community Verified',
   'community', 'none', false, '#10b981'),
  ('expert-contributor',  'Expert Contributor',
   'moderator', 'none', true,  '#3b82f6'),
  ('helpful-responder',   'Helpful Responder',
   'community', 'none', false, '#10b981'),
  ('reliable-handoff',    'Reliable Handoff',
   'community', 'none', false, '#10b981'),
  ('consistent-streak',   'Consistent Streak',
   'automated', 'none', false, '#f59e0b');


-- ============================================================
-- ENTITY FLAGS
-- PLAIN TABLE — not an entity.
-- Applied to any entity as a community/moderator concern marker.
-- ============================================================
create table public.entity_flags (
  id                 uuid primary key default gen_random_uuid(),
  entity_id          uuid not null
    references public.entities(id) on delete cascade,
  entity_kind        text not null,
  flag_definition_id uuid not null
    references public.entity_flag_definitions(id),
  -- evidence linking: optional document explaining the flag
  document_id        uuid references public.documents(id),
  applied_by         uuid references public.profiles(id),
  applied_by_kind    text not null default 'community'
    check (applied_by_kind in (
      'platform','moderator','community','automated'
    )),
  support_count      int not null default 1,
  status             text not null default 'active'
    check (status in ('active','disputed','removed','expired')),
  expires_at         timestamptz,
  removed_by         uuid references public.profiles(id),
  removed_at         timestamptz,
  removal_reason     text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create trigger trg_entity_flags_updated_at
  before update on public.entity_flags
  for each row execute function private.set_updated_at();

create index idx_entity_flags_entity
  on public.entity_flags (entity_id, status)
  where status = 'active';
create index idx_entity_flags_definition
  on public.entity_flags (flag_definition_id, status);
create index idx_entity_flags_expiring
  on public.entity_flags (expires_at)
  where expires_at is not null and status = 'active';

alter table public.entity_flags enable row level security;

create policy entity_flags_select on public.entity_flags
  for select using (
    status = 'active'
    or applied_by = auth.uid()
  );
create policy entity_flags_insert on public.entity_flags
  for insert with check (
    applied_by = auth.uid()
    or applied_by is null     -- automated flags
  );
create policy entity_flags_update on public.entity_flags
  for update using (
    applied_by = auth.uid()
    or exists (
      select 1 from public.community_roles cr
      where cr.profile_id = auth.uid()
        and cr.role in ('moderator','flag_reviewer')
        and cr.is_active = true
    )
  );


-- ============================================================
-- ENTITY FLAG SUPPORT
-- Community piles on to support an existing flag.
-- Collapses to support_count on entity_flags.
-- PLAIN TABLE — not an entity.
-- ============================================================
create table public.entity_flag_support (
  flag_id    uuid not null
    references public.entity_flags(id) on delete cascade,
  profile_id uuid not null
    references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (flag_id, profile_id)
);

create index idx_flag_support_flag
  on public.entity_flag_support (flag_id);

-- sync support_count on entity_flags when support changes
create or replace function private.sync_flag_support_count()
returns trigger language plpgsql security definer
set search_path = '' as $$
declare
  v_flag_id uuid := coalesce(new.flag_id, old.flag_id);
begin
  update public.entity_flags
  set support_count = (
    select count(*)
    from public.entity_flag_support
    where flag_id = v_flag_id
  )
  where id = v_flag_id;
  return coalesce(new, old);
end;
$$;

create trigger trg_sync_flag_support
  after insert or delete on public.entity_flag_support
  for each row execute function private.sync_flag_support_count();

alter table public.entity_flag_support enable row level security;

create policy flag_support_select on public.entity_flag_support
  for select using (true);
create policy flag_support_insert on public.entity_flag_support
  for insert with check (profile_id = auth.uid());
create policy flag_support_delete on public.entity_flag_support
  for delete using (profile_id = auth.uid());


-- ============================================================
-- ENTITY RECOGNITION TAGS
-- Positive markers awarded to entities.
-- PLAIN TABLE — not an entity.
-- ============================================================
create table public.entity_recognition_tags (
  id                   uuid primary key default gen_random_uuid(),
  entity_id            uuid not null
    references public.entities(id) on delete cascade,
  entity_kind          text not null,
  tag_code             text not null,
  awarded_by           uuid references public.profiles(id),
  awarded_by_kind      text not null default 'community'
    check (awarded_by_kind in (
      'platform','moderator','community','automated'
    )),
  facilitation_rule_id uuid
    references public.facilitation_rules(id),
  status               text not null default 'active'
    check (status in ('active','removed','expired')),
  expires_at           timestamptz,
  created_at           timestamptz not null default now(),
  unique (entity_id, tag_code)
);

create index idx_recognition_entity
  on public.entity_recognition_tags (entity_id, status)
  where status = 'active';

alter table public.entity_recognition_tags enable row level security;

create policy recognition_select on public.entity_recognition_tags
  for select using (status = 'active');
create policy recognition_insert on public.entity_recognition_tags
  for insert with check (
    awarded_by = auth.uid()
    or awarded_by is null
  );
create policy recognition_update on public.entity_recognition_tags
  for update using (
    awarded_by = auth.uid()
    or exists (
      select 1 from public.community_roles cr
      where cr.profile_id = auth.uid()
        and cr.role in ('moderator','flag_reviewer')
        and cr.is_active = true
    )
  );


-- ============================================================
-- PLATFORM RULE VIOLATIONS
-- High-priority pipeline for platform rule breaches.
-- Distinct from community facilitation scoring.
-- ============================================================
create table public.platform_rule_violations (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null
    references public.profiles(id) on delete cascade,
  rule_id     uuid references public.facilitation_rules(id),
  entity_id   uuid references public.entities(id) on delete set null,
  detected_by text not null default 'user_report'
    check (detected_by in (
      'user_report','automated','moderator','system'
    )),
  reporter_id uuid references public.profiles(id),
  severity    int not null default 1 check (severity between 1 and 5),
  context     jsonb,
  status      text not null default 'pending'
    check (status in (
      'pending','confirmed','dismissed','appealed','overturned'
    )),
  action_taken   text,
  reviewed_by    uuid references public.profiles(id),
  reviewed_at    timestamptz,
  created_at     timestamptz not null default now()
);

create index idx_violations_pending
  on public.platform_rule_violations (status, created_at)
  where status = 'pending';
create index idx_violations_profile
  on public.platform_rule_violations (profile_id);

alter table public.platform_rule_violations enable row level security;

create policy violations_select on public.platform_rule_violations
  for select using (
    profile_id  = auth.uid()
    or reporter_id = auth.uid()
    or exists (
      select 1 from public.community_roles cr
      where cr.profile_id = auth.uid()
        and cr.role        = 'moderator'
        and cr.is_active   = true
    )
  );
create policy violations_insert on public.platform_rule_violations
  for insert with check (
    reporter_id = auth.uid()
    or reporter_id is null
  );
create policy violations_update on public.platform_rule_violations
  for update using (
    exists (
      select 1 from public.community_roles cr
      where cr.profile_id = auth.uid()
        and cr.role        = 'moderator'
        and cr.is_active   = true
    )
  );


-- ============================================================
-- MODERATION TASKS
-- Unified queue for all moderation work.
-- Replaces separate per-feature review queues.
-- ============================================================
create table public.moderation_tasks (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in (
    'platform_violation',
    'flag_dispute',
    'content_review',
    'account_review',
    'appeal_review'
  )),
  priority    int not null default 3 check (priority between 1 and 5),
  -- source: exactly one set depending on kind
  violation_id  uuid references public.platform_rule_violations(id),
  flag_id       uuid references public.entity_flags(id),
  profile_id    uuid references public.profiles(id),
  -- what entity this task concerns
  entity_id     uuid references public.entities(id) on delete set null,
  entity_kind   text,
  -- assignment and resolution
  summary       text,
  assigned_to   uuid references public.profiles(id),
  assigned_at   timestamptz,
  status        text not null default 'pending'
    check (status in (
      'pending','in_review','resolved','escalated'
    )),
  resolution    text,
  resolved_by   uuid references public.profiles(id),
  resolved_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create trigger trg_moderation_tasks_updated_at
  before update on public.moderation_tasks
  for each row execute function private.set_updated_at();

create index idx_moderation_tasks_pending
  on public.moderation_tasks (priority desc, created_at asc)
  where status = 'pending';
create index idx_moderation_tasks_assigned
  on public.moderation_tasks (assigned_to, status)
  where assigned_to is not null;

alter table public.moderation_tasks enable row level security;

create policy moderation_tasks_select on public.moderation_tasks
  for select using (
    profile_id = auth.uid()
    or assigned_to = auth.uid()
    or exists (
      select 1 from public.community_roles cr
      where cr.profile_id = auth.uid()
        and cr.role        = 'moderator'
        and cr.is_active   = true
    )
  );
create policy moderation_tasks_insert on public.moderation_tasks
  for insert with check (
    exists (
      select 1 from public.community_roles cr
      where cr.profile_id = auth.uid()
        and cr.role        = 'moderator'
        and cr.is_active   = true
    )
    or true  -- system inserts allowed via security definer functions
  );
create policy moderation_tasks_update on public.moderation_tasks
  for update using (
    assigned_to = auth.uid()
    or exists (
      select 1 from public.community_roles cr
      where cr.profile_id = auth.uid()
        and cr.role        = 'moderator'
        and cr.is_active   = true
    )
  );


-- ============================================================
-- AUTO-CREATE MODERATION TASK ON SEVERE VIOLATION
-- ============================================================
create or replace function private.create_violation_task()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if new.severity >= 3 then
    insert into public.moderation_tasks (
      kind, priority, violation_id,
      profile_id, entity_id, entity_kind, summary
    ) values (
      'platform_violation',
      case new.severity
        when 5 then 1
        when 4 then 2
        else 3
      end,
      new.id,
      new.profile_id,
      new.entity_id,
      'violation',
      'Platform rule violation (severity ' || new.severity || ')'
    );
  end if;
  return new;
end;
$$;

create trigger trg_create_violation_task
  after insert on public.platform_rule_violations
  for each row execute function private.create_violation_task();


-- ============================================================
-- EMIT EVENT WHEN FLAG APPLIED
-- Notifies entity owner that their content was flagged
-- ============================================================
create or replace function private.emit_flag_event()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  perform public.emit_event(
    new.entity_kind,
    new.entity_id,
    'flag_applied',
    new.applied_by,
    jsonb_build_object(
      'flag_id',   new.id,
      'flag_code', (
        select code from public.entity_flag_definitions
        where id = new.flag_definition_id
      )
    )
  );
  return new;
end;
$$;

create trigger trg_emit_flag_event
  after insert on public.entity_flags
  for each row execute function private.emit_flag_event();


-- ============================================================
-- EXPIRE OLD FLAGS
-- Called by the scheduler (reclaim_stalled_jobs pattern)
-- ============================================================
create or replace function private.expire_old_flags()
returns int language plpgsql security definer
set search_path = '' as $$
declare
  v_count int;
begin
  update public.entity_flags
  set status = 'expired'
  where status    = 'active'
    and expires_at < now();

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

insert into public.scheduled_tasks (
  kind, rrule, next_run_at, payload
) values (
  'expire_flags',
  'FREQ=HOURLY;INTERVAL=6',
  now() + interval '6 hours',
  '{}'
);


-- ============================================================
-- GRANTS
-- ============================================================
grant usage on schema public to anon, authenticated;

grant select on public.entity_flag_definitions  to anon, authenticated;
grant select on public.entity_flags             to anon, authenticated;
grant insert, update on public.entity_flags     to authenticated;
grant select on public.entity_flag_support      to anon, authenticated;
grant insert, delete on public.entity_flag_support to authenticated;
grant select on public.entity_recognition_tags  to anon, authenticated;
grant insert, update on public.entity_recognition_tags to authenticated;
grant select on public.platform_rule_violations to authenticated;
grant insert on public.platform_rule_violations to authenticated;
grant select, update on public.moderation_tasks to authenticated;
grant insert on public.moderation_tasks         to authenticated;

grant execute on function private.expire_old_flags()
  to authenticated;