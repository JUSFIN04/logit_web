-- ============================================================
-- FACILITATION RULE SETS
-- Named collections of rules with authority and scope.
-- Three-tier authority: platform → community → personal.
-- Platform rules cannot be overridden by community rules.
-- ============================================================
create table public.facilitation_rule_sets (
  id          uuid primary key references public.entities(id) on delete cascade,
  title       text not null,
  description text,
  scope       text not null default 'community'
    check (scope in (
      'global','community','group','demographic',
      'folder','document','personal','custom'
    )),
  authority   text not null default 'community'
    check (authority in ('platform','community','personal')),
  is_mandatory     bool not null default false,
  enforcement_kind text not null default 'score'
    check (enforcement_kind in (
      'score','flag','restrict','suspend','escalate'
    )),
  governance_kind  text not null default 'admin_only'
    check (governance_kind in (
      'wiki_vote','admin_only','open_proposal','inherited'
    )),
  parent_rule_set_id uuid
    references public.facilitation_rule_sets(id),
  group_id    uuid references public.groups(id) on delete cascade,
  is_active   bool not null default true,
  created_by  uuid references public.profiles(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger trg_facilitation_rule_sets_updated_at
  before update on public.facilitation_rule_sets
  for each row execute function private.set_updated_at();

create index idx_rule_sets_scope
  on public.facilitation_rule_sets (scope, authority)
  where is_active = true;
create index idx_rule_sets_group
  on public.facilitation_rule_sets (group_id)
  where group_id is not null;


-- ============================================================
-- ENTITY TRIGGER for facilitation_rule_sets
-- ============================================================
create or replace function private.entity_insert_rule_set()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if new.id is null then
    insert into public.entities (id, kind)
    values (gen_random_uuid(), 'facilitation_rule_set')
    returning id into new.id;
  else
    insert into public.entities (id, kind)
    values (new.id, 'facilitation_rule_set');
  end if;
  return new;
end;
$$;

create trigger trg_entity_insert_rule_set
  before insert on public.facilitation_rule_sets
  for each row execute function private.entity_insert_rule_set();


-- ============================================================
-- FACILITATION RULES
-- Individual rules within a rule set.
-- Each rule is a document explaining rationale + criteria.
-- ============================================================
create table public.facilitation_rules (
  id              uuid primary key
    references public.entities(id) on delete cascade,
  rule_set_id     uuid not null
    references public.facilitation_rule_sets(id) on delete cascade,
  title           text not null,
  -- trigger: what event causes this rule to evaluate
  trigger_event_code   text,
  trigger_entity_kinds text[],
  trigger_conditions   jsonb,
  -- scoring
  dimension  text not null check (dimension in (
    'content','social','governance','resources',
    'knowledge','mentorship','reliability'
  )),
  score_kind text not null default 'reputation'
    check (score_kind in ('reputation','behavior','both')),
  base_score numeric not null,
  scales_with_reach bool not null default false,
  decay_days int,
  -- platform rules: cannot be deprecated by community vote
  is_platform_defined bool not null default false,
  -- when base_score is very negative, can trigger enforcement
  enforcement_override text
    check (enforcement_override in (
      'flag','restrict','suspend','escalate'
    )),
  -- lifecycle
  status text not null default 'active'
    check (status in (
      'proposed','active','suspended','deprecated','contested'
    )),
  version       int not null default 1,
  supersedes_rule_id uuid
    references public.facilitation_rules(id),
  created_by    uuid references public.profiles(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create trigger trg_facilitation_rules_updated_at
  before update on public.facilitation_rules
  for each row execute function private.set_updated_at();

create index idx_facilitation_rules_set
  on public.facilitation_rules (rule_set_id, status)
  where status = 'active';
create index idx_facilitation_rules_trigger
  on public.facilitation_rules (trigger_event_code)
  where status = 'active' and trigger_event_code is not null;


-- ============================================================
-- ENTITY TRIGGER for facilitation_rules
-- ============================================================
create or replace function private.entity_insert_facilitation_rule()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if new.id is null then
    insert into public.entities (id, kind)
    values (gen_random_uuid(), 'facilitation_rule')
    returning id into new.id;
  else
    insert into public.entities (id, kind)
    values (new.id, 'facilitation_rule');
  end if;
  return new;
end;
$$;

create trigger trg_entity_insert_facilitation_rule
  before insert on public.facilitation_rules
  for each row execute function private.entity_insert_facilitation_rule();


-- ============================================================
-- FACILITATION CONFIG
-- Externalized parameters so tuning doesn't need migrations
-- ============================================================
create table public.facilitation_config (
  key         text primary key,
  value       numeric not null,
  description text,
  updated_at  timestamptz not null default now()
);

insert into public.facilitation_config (key, value, description) values
  ('sigmoid_divisor',         500,  'Normalization curve divisor'),
  ('reputation_tier_pioneer', -20,  'Score threshold for pioneer tier'),
  ('reputation_tier_neutral',  0,   'Score threshold for neutral tier'),
  ('reputation_tier_contributing', 20, 'Contributing tier threshold'),
  ('reputation_tier_established',  40, 'Established tier threshold'),
  ('reputation_tier_leading',      65, 'Leading tier threshold'),
  ('behavior_tier_concerning', -30, 'Concerning behavior threshold'),
  ('behavior_tier_neutral',    0,   'Neutral behavior threshold'),
  ('behavior_tier_positive',   20,  'Positive behavior threshold'),
  ('reach_window_days',        90,  'Days for reach multiplier window');


-- ============================================================
-- PROFILE RULE SET MEMBERSHIPS
-- Which rule sets apply to each profile
-- ============================================================
create table public.profile_rule_set_memberships (
  profile_id      uuid not null
    references public.profiles(id) on delete cascade,
  rule_set_id     uuid not null
    references public.facilitation_rule_sets(id) on delete cascade,
  membership_kind text not null default 'automatic'
    check (membership_kind in (
      'automatic','group_member','opted_in','opted_out'
    )),
  created_at timestamptz not null default now(),
  primary key (profile_id, rule_set_id)
);

create index idx_memberships_profile
  on public.profile_rule_set_memberships (profile_id);


-- ============================================================
-- FACILITATION LEDGER
-- Append-only. One entry per rule match per event.
-- Never UPDATE or DELETE.
-- ============================================================
create table public.facilitation_ledger (
  id           uuid primary key default gen_random_uuid(),
  profile_id   uuid not null
    references public.profiles(id) on delete cascade,
  rule_id      uuid references public.facilitation_rules(id),
  event_code   text not null,
  entity_id    uuid references public.entities(id) on delete set null,
  context      text,
  score_delta  numeric not null,
  reach_multiplier numeric not null default 1,
  confidence   numeric not null default 1,
  note         text,
  created_at   timestamptz not null default now()
);

create index idx_facilitation_ledger_profile
  on public.facilitation_ledger (profile_id, created_at desc);
create index idx_facilitation_ledger_rule
  on public.facilitation_ledger (rule_id, created_at desc)
  where rule_id is not null;


-- ============================================================
-- RULE AGREEMENTS
-- Explicit assent/acceptance for rules that require it.
-- ============================================================
create table public.rule_agreements (
  profile_id    uuid not null
    references public.profiles(id) on delete cascade,
  rule_id       uuid not null
    references public.facilitation_rules(id) on delete cascade,
  agreed_at     timestamptz not null default now(),
  agreement_note text,
  primary key (profile_id, rule_id)
);


-- ============================================================
-- RLS
-- ============================================================
alter table public.facilitation_rule_sets enable row level security;
alter table public.facilitation_rules enable row level security;
alter table public.facilitation_ledger enable row level security;
alter table public.facilitation_config enable row level security;
alter table public.profile_rule_set_memberships enable row level security;
alter table public.rule_agreements enable row level security;

create policy facilitation_rule_sets_select on public.facilitation_rule_sets
  for select using (is_active = true);
create policy facilitation_rule_sets_insert on public.facilitation_rule_sets
  for insert with check (created_by = auth.uid() or created_by is null);
create policy facilitation_rule_sets_update on public.facilitation_rule_sets
  for update using (created_by = auth.uid());

create policy facilitation_rules_select on public.facilitation_rules
  for select using (status = 'active' or created_by = auth.uid());
create policy facilitation_rules_insert on public.facilitation_rules
  for insert with check (created_by = auth.uid() or created_by is null);
create policy facilitation_rules_update on public.facilitation_rules
  for update using (created_by = auth.uid());

create policy facilitation_ledger_select on public.facilitation_ledger
  for select using (profile_id = auth.uid());
create policy facilitation_ledger_insert on public.facilitation_ledger
  for insert with check (false);

create policy facilitation_config_select on public.facilitation_config
  for select using (true);

create policy profile_rule_set_memberships_select
  on public.profile_rule_set_memberships
  for select using (profile_id = auth.uid());

create policy rule_agreements_select on public.rule_agreements
  for select using (profile_id = auth.uid());
create policy rule_agreements_insert on public.rule_agreements
  for insert with check (profile_id = auth.uid());
create policy rule_agreements_delete on public.rule_agreements
  for delete using (profile_id = auth.uid());


-- ============================================================
-- SEED: global platform rule set + platform rules
-- ============================================================
insert into public.facilitation_rule_sets (
  title,
  description,
  scope,
  authority,
  is_mandatory,
  enforcement_kind,
  governance_kind,
  is_active,
  created_by
)
values (
  'Global Platform Facilitation Baseline',
  'Platform-defined baseline rules applied to all profiles.',
  'global',
  'platform',
  true,
  'score',
  'inherited',
  true,
  null
)
on conflict do nothing;

insert into public.facilitation_rules (
  rule_set_id,
  title,
  trigger_event_code,
  trigger_entity_kinds,
  dimension,
  score_kind,
  base_score,
  scales_with_reach,
  is_platform_defined,
  status,
  created_by
)
select
  rs.id,
  x.title,
  x.trigger_event_code,
  x.trigger_entity_kinds,
  x.dimension,
  x.score_kind,
  x.base_score,
  x.scales_with_reach,
  true,
  'active',
  null
from (
  values
    ('Constructive document contribution', 'document_created', array['document']::text[], 'content', 'reputation', 5::numeric, true),
    ('Helpful community interaction', 'community_helpful', array['profile','group']::text[], 'social', 'reputation', 3::numeric, true),
    ('Policy violation signal', 'policy_violation', array['document','profile','group']::text[], 'governance', 'behavior', -10::numeric, false)
) as x(title, trigger_event_code, trigger_entity_kinds, dimension, score_kind, base_score, scales_with_reach)
join public.facilitation_rule_sets rs
  on rs.scope = 'global'
 and rs.authority = 'platform'
 and rs.title = 'Global Platform Facilitation Baseline'
left join public.facilitation_rules fr
  on fr.rule_set_id = rs.id
 and fr.title = x.title
where fr.id is null;


-- ============================================================
-- VIEWS
-- ============================================================
create or replace view public.facilitation_scores as
with cfg as (
  select
    coalesce(max(value) filter (where key = 'sigmoid_divisor'), 500) as divisor,
    coalesce(max(value) filter (where key = 'reputation_tier_pioneer'), -20) as rep_pioneer,
    coalesce(max(value) filter (where key = 'reputation_tier_neutral'), 0) as rep_neutral,
    coalesce(max(value) filter (where key = 'reputation_tier_contributing'), 20) as rep_contributing,
    coalesce(max(value) filter (where key = 'reputation_tier_established'), 40) as rep_established,
    coalesce(max(value) filter (where key = 'reputation_tier_leading'), 65) as rep_leading,
    coalesce(max(value) filter (where key = 'behavior_tier_concerning'), -30) as behavior_concerning,
    coalesce(max(value) filter (where key = 'behavior_tier_neutral'), 0) as behavior_neutral,
    coalesce(max(value) filter (where key = 'behavior_tier_positive'), 20) as behavior_positive
  from public.facilitation_config
),
agg as (
  select
    fl.profile_id,
    sum(
      case
        when fr.score_kind in ('reputation','both') then
          fl.score_delta * fl.reach_multiplier * fl.confidence
        else 0
      end
    ) as raw_reputation,
    sum(
      case
        when fr.score_kind in ('behavior','both') then
          fl.score_delta * fl.confidence
        else 0
      end
    ) as raw_behavior
  from public.facilitation_ledger fl
  left join public.facilitation_rules fr on fr.id = fl.rule_id
  group by fl.profile_id
)
select
  a.profile_id,
  a.raw_reputation,
  a.raw_behavior,
  round((200.0 / (1 + exp(-a.raw_reputation / nullif(cfg.divisor, 0)))) - 100, 4)
    as reputation_score,
  round((200.0 / (1 + exp(-a.raw_behavior / nullif(cfg.divisor, 0)))) - 100, 4)
    as behavior_score,
  case
    when ((200.0 / (1 + exp(-a.raw_reputation / nullif(cfg.divisor, 0)))) - 100) >= cfg.rep_leading then 'leading'
    when ((200.0 / (1 + exp(-a.raw_reputation / nullif(cfg.divisor, 0)))) - 100) >= cfg.rep_established then 'established'
    when ((200.0 / (1 + exp(-a.raw_reputation / nullif(cfg.divisor, 0)))) - 100) >= cfg.rep_contributing then 'contributing'
    when ((200.0 / (1 + exp(-a.raw_reputation / nullif(cfg.divisor, 0)))) - 100) >= cfg.rep_neutral then 'neutral'
    else 'pioneer'
  end as reputation_tier,
  case
    when ((200.0 / (1 + exp(-a.raw_behavior / nullif(cfg.divisor, 0)))) - 100) >= cfg.behavior_positive then 'positive'
    when ((200.0 / (1 + exp(-a.raw_behavior / nullif(cfg.divisor, 0)))) - 100) >= cfg.behavior_neutral then 'neutral'
    when ((200.0 / (1 + exp(-a.raw_behavior / nullif(cfg.divisor, 0)))) - 100) >= cfg.behavior_concerning then 'concerning'
    else 'critical'
  end as behavior_tier
from agg a
cross join cfg;

create or replace view public.facilitation_display as
select
  p.id as profile_id,
  p.username,
  p.display_name,
  fs.reputation_score,
  fs.behavior_score,
  fs.reputation_tier,
  fs.behavior_tier
from public.profiles p
left join public.facilitation_scores fs
  on fs.profile_id = p.id;


-- ============================================================
-- FUNCTIONS
-- ============================================================
create or replace function public.find_applicable_rules(
  p_profile_id uuid,
  p_event_code text,
  p_entity_id  uuid default null,
  p_entity_kind text default null
) returns setof public.facilitation_rules
language sql
security definer
set search_path = '' as $$
  select fr.*
  from public.facilitation_rules fr
  join public.profile_rule_set_memberships m
    on m.rule_set_id = fr.rule_set_id
   and m.profile_id = p_profile_id
  where fr.status = 'active'
    and (
      fr.trigger_event_code is null
      or fr.trigger_event_code = p_event_code
    )
    and (
      fr.trigger_entity_kinds is null
      or p_entity_kind is null
      or p_entity_kind = any(fr.trigger_entity_kinds)
    );
$$;

create or replace function public.award_facilitation(
  p_profile_id uuid,
  p_event_code text,
  p_entity_id  uuid default null,
  p_context    text default null,
  p_actor_id   uuid default null
) returns numeric
language plpgsql
security definer
set search_path = '' as $$
declare
  v_total numeric := 0;
  v_reach_days int := 90;
  v_reach_count int := 0;
  r public.facilitation_rules;
begin
  select coalesce(value::int, 90)
    into v_reach_days
  from public.facilitation_config
  where key = 'reach_window_days';

  if p_entity_id is not null then
    select count(*)
      into v_reach_count
    from public.observable_events oe
    where oe.entity_id = p_entity_id
      and oe.created_at >= now() - make_interval(days => v_reach_days);
  end if;

  for r in
    select *
    from public.find_applicable_rules(
      p_profile_id,
      p_event_code,
      p_entity_id,
      null
    )
  loop
    insert into public.facilitation_ledger (
      profile_id,
      rule_id,
      event_code,
      entity_id,
      context,
      score_delta,
      reach_multiplier,
      confidence,
      note
    ) values (
      p_profile_id,
      r.id,
      p_event_code,
      p_entity_id,
      p_context,
      r.base_score,
      case
        when r.scales_with_reach then greatest(1, least(5, 1 + (v_reach_count / 25.0)))
        else 1
      end,
      1,
      'facilitation award'
    );

    v_total := v_total + r.base_score;
  end loop;

  return v_total;
end;
$$;


-- ============================================================
-- TRIGGERS
-- ============================================================
create or replace function private.sync_facilitation_tier()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  update public.profiles p
  set reputation_tier = fs.reputation_tier
  from public.facilitation_scores fs
  where p.id = new.profile_id
    and fs.profile_id = new.profile_id;
  return new;
end;
$$;

create trigger trg_sync_facilitation_tier
  after insert on public.facilitation_ledger
  for each row execute function private.sync_facilitation_tier();

create or replace function private.enroll_in_global_rules()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  insert into public.profile_rule_set_memberships (
    profile_id,
    rule_set_id,
    membership_kind
  )
  select
    new.id,
    frs.id,
    'automatic'
  from public.facilitation_rule_sets frs
  where frs.scope = 'global'
    and frs.authority = 'platform'
    and frs.is_active = true
  on conflict do nothing;

  return new;
end;
$$;

create trigger trg_enroll_in_global_rules
  after insert on public.profiles
  for each row execute function private.enroll_in_global_rules();

create or replace function private.award_facilitation_document()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if TG_OP = 'INSERT' then
    perform public.award_facilitation(
      new.owner_id,
      'document_created',
      new.id,
      'document_create',
      new.owner_id
    );
  end if;
  return new;
end;
$$;

create trigger trg_award_facilitation_document
  after insert on public.documents
  for each row execute function private.award_facilitation_document();


-- backfill membership for existing profiles
insert into public.profile_rule_set_memberships (
  profile_id,
  rule_set_id,
  membership_kind
)
select p.id, frs.id, 'automatic'
from public.profiles p
join public.facilitation_rule_sets frs
  on frs.scope = 'global'
 and frs.authority = 'platform'
 and frs.is_active = true
on conflict do nothing;


-- ============================================================
-- GRANTS
-- ============================================================
grant usage on schema public to anon, authenticated;

grant select on public.facilitation_rule_sets to anon, authenticated;
grant insert, update on public.facilitation_rule_sets to authenticated;

grant select on public.facilitation_rules to anon, authenticated;
grant insert, update on public.facilitation_rules to authenticated;

grant select on public.facilitation_ledger to authenticated;

grant select on public.facilitation_config to anon, authenticated;

grant select on public.profile_rule_set_memberships to authenticated;

grant select, insert, delete on public.rule_agreements to authenticated;

grant select on public.facilitation_scores to anon, authenticated;
grant select on public.facilitation_display to anon, authenticated;

grant execute on function public.find_applicable_rules(uuid, text, uuid, text)
  to authenticated;
grant execute on function public.award_facilitation(uuid, text, uuid, text, uuid)
  to authenticated;