-- ============================================================
-- CURRENCIES
-- Four classes: social, achievement, game, platform
-- Balance is always derived from sum() on the ledger.
-- Never stored directly — ledger is the source of truth.
-- ============================================================
create table public.currencies (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  label       text not null,
  description text,
  class       text not null check (class in (
    'social',       -- signals: karma, reputation points
    'achievement',  -- XP, levels, cannot be transferred
    'game',         -- arcade coins, convertible upward one-way
    'platform'      -- credits, purchasable and transferable
  )),
  -- display
  symbol      text,
  icon        text,
  -- transferability
  is_transferable bool not null default false,
  is_purchasable  bool not null default false,
  -- soft cap: warn UI when balance exceeds this
  soft_cap    numeric,
  is_active   bool not null default true,
  created_at  timestamptz not null default now()
);

insert into public.currencies (code, label, class, symbol, is_transferable) values
  ('KARMA',  'Karma',       'social',       'K',  false),
  ('XP',     'Experience',  'achievement',  'XP', false),
  ('COIN',   'Coins',       'game',         '🪙', false),
  ('CREDIT', 'Credits',     'platform',     '$',  true);


-- ============================================================
-- POINT KINDS (lookup)
-- Source of truth for allowed ledger/rule kinds.
-- ============================================================
create table public.point_kinds (
  code        text primary key,
  label       text not null,
  description text,
  is_active   bool not null default true
);

insert into public.point_kinds (code, label, description) values
  ('content_created', 'Content Created', 'Award for creating content'),
  ('content_quality', 'Content Quality', 'Award for quality/engagement signals'),
  ('assessment_passed', 'Assessment Passed', 'Award for passing an assessment'),
  ('goal_completed', 'Goal Completed', 'Award for completing a goal'),
  ('buddy_active', 'Buddy Active', 'Award for active buddy participation'),
  ('community_contribution', 'Community Contribution', 'Award for community participation'),
  ('spend', 'Spend', 'Debit from spending currency'),
  ('adjustment', 'Adjustment', 'Manual ledger adjustment'),
  ('transfer_in', 'Transfer In', 'Credit from transfer'),
  ('transfer_out', 'Transfer Out', 'Debit from transfer'),
  ('refund', 'Refund', 'Credit from refund')
on conflict (code) do nothing;

alter table public.point_kinds enable row level security;

create policy point_kinds_read on public.point_kinds
  for select using (true);


-- ============================================================
-- CURRENCY LEDGER
-- Append-only. Balance = sum of all entries for a profile+currency.
-- Never UPDATE or DELETE rows here.
-- ============================================================
create table public.currency_ledger (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null
    references public.profiles(id) on delete cascade,
  currency_id uuid not null
    references public.currencies(id),
  amount      numeric not null,          -- positive = credit, negative = debit
  kind        text not null
    references public.point_kinds(code),
  entity_id   uuid references public.entities(id) on delete set null,
  note        text,
  -- running balance snapshot (informational, not authoritative)
  balance_after numeric,
  created_at  timestamptz not null default now()
);

create index idx_ledger_profile_currency
  on public.currency_ledger (profile_id, currency_id, created_at desc);
create index idx_ledger_entity
  on public.currency_ledger (entity_id)
  where entity_id is not null;

alter table public.currency_ledger enable row level security;

-- users can only see their own ledger
create policy ledger_select on public.currency_ledger
  for select using (profile_id = auth.uid());

-- only platform functions write to the ledger
create policy ledger_insert on public.currency_ledger
  for insert with check (false);


-- ============================================================
-- CURRENCY BALANCES VIEW
-- Authoritative balance derived from ledger sum
-- ============================================================
create or replace view public.currency_balances as
select
  cl.profile_id,
  cl.currency_id,
  c.code,
  c.label,
  c.class,
  c.symbol,
  sum(cl.amount) as balance
from public.currency_ledger cl
join public.currencies c on c.id = cl.currency_id
group by cl.profile_id, cl.currency_id,
         c.code, c.label, c.class, c.symbol;


-- ============================================================
-- POINT RULES
-- Defines how many points each action awards
-- ============================================================
create table public.point_rules (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null references public.point_kinds(code),
  currency_id uuid not null references public.currencies(id),
  amount      numeric not null,
  -- daily cap: max awards of this kind per day per user
  daily_cap   int,
  is_active   bool not null default true,
  created_at  timestamptz not null default now(),
  unique (kind, currency_id)
);

insert into public.point_rules (kind, currency_id, amount, daily_cap)
select 'content_created', id, 5,  10 from public.currencies where code = 'XP'
union all
select 'content_quality',  id, 10, 20 from public.currencies where code = 'KARMA'
union all
select 'assessment_passed',id, 50, 5  from public.currencies where code = 'XP'
union all
select 'goal_completed',   id, 100,3  from public.currencies where code = 'XP'
union all
select 'buddy_active',     id, 5,  1  from public.currencies where code = 'XP'
union all
select 'community_contribution', id, 2, 10 from public.currencies where code = 'KARMA';


-- ============================================================
-- LEVEL THRESHOLDS
-- XP required for each level
-- ============================================================
create table public.level_thresholds (
  level       int primary key check (level >= 1),
  xp_required numeric not null,
  label       text
);

insert into public.level_thresholds (level, xp_required, label) values
  (1,    0,    'Newcomer'),
  (2,    100,  'Contributor'),
  (3,    300,  'Member'),
  (4,    600,  'Regular'),
  (5,    1000, 'Established'),
  (6,    1500, 'Trusted'),
  (7,    2200, 'Experienced'),
  (8,    3000, 'Senior'),
  (9,    4000, 'Expert'),
  (10,   5500, 'Master');


-- ============================================================
-- AWARD POINTS FUNCTION
-- The only way to write to currency_ledger.
-- Checks daily caps before awarding.
-- ============================================================
create or replace function public.award_points(
  p_profile_id uuid,
  p_kind       text,
  p_entity_id  uuid  default null,
  p_note       text  default null
) returns numeric language plpgsql security definer
set search_path = '' as $$
declare
  v_rule      public.point_rules;
  v_today_count int;
  v_balance   numeric;
begin
  -- find the rule for this kind
  select pr.* into v_rule
  from public.point_rules pr
  join public.currencies c on c.id = pr.currency_id
  where pr.kind      = p_kind
    and pr.is_active = true
  limit 1;

  if v_rule is null then
    return 0;  -- no rule defined, silently skip
  end if;

  -- check daily cap
  if v_rule.daily_cap is not null then
    select count(*) into v_today_count
    from public.currency_ledger
    where profile_id  = p_profile_id
      and currency_id = v_rule.currency_id
      and kind        = p_kind
      and created_at >= date_trunc('day', now());

    if v_today_count >= v_rule.daily_cap then
      return 0;  -- cap reached
    end if;
  end if;

  -- get current balance for snapshot
  select coalesce(sum(amount), 0) into v_balance
  from public.currency_ledger
  where profile_id  = p_profile_id
    and currency_id = v_rule.currency_id;

  -- write ledger entry
  insert into public.currency_ledger (
    profile_id, currency_id, amount, kind,
    entity_id, note, balance_after
  ) values (
    p_profile_id,
    v_rule.currency_id,
    v_rule.amount,
    p_kind,
    p_entity_id,
    p_note,
    v_balance + v_rule.amount
  );

  return v_rule.amount;
end;
$$;


-- ============================================================
-- SPEND POINTS FUNCTION
-- Debits currency_ledger. Returns false if insufficient balance.
-- ============================================================
create or replace function public.spend_points(
  p_profile_id uuid,
  p_currency_code text,
  p_amount     numeric,
  p_kind       text,
  p_entity_id  uuid  default null,
  p_note       text  default null
) returns bool language plpgsql security definer
set search_path = '' as $$
declare
  v_currency  public.currencies;
  v_balance   numeric;
begin
  select * into v_currency
  from public.currencies
  where code = p_currency_code and is_active = true;

  if v_currency is null then
    return false;
  end if;

  select coalesce(sum(amount), 0) into v_balance
  from public.currency_ledger
  where profile_id  = p_profile_id
    and currency_id = v_currency.id;

  if v_balance < p_amount then
    return false;  -- insufficient balance
  end if;

  insert into public.currency_ledger (
    profile_id, currency_id, amount, kind,
    entity_id, note, balance_after
  ) values (
    p_profile_id,
    v_currency.id,
    -p_amount,           -- negative = debit
    p_kind,
    p_entity_id,
    p_note,
    v_balance - p_amount
  );

  return true;
end;
$$;


-- ============================================================
-- VOTES
-- -1 or +1 on any entity.
-- Context: ranking (feed order), quality (content signal),
--          reaction (lightweight response)
-- NOT entities — high volume transactional rows
-- ============================================================
create table public.votes (
  id          uuid primary key default gen_random_uuid(),
  entity_id   uuid not null references public.entities(id) on delete cascade,
  entity_kind text not null,
  voter_id    uuid not null references public.profiles(id) on delete cascade,
  value       int  not null check (value in (-1, 1)),
  context     text not null default 'ranking'
    check (context in ('ranking','quality','reaction')),
  created_at  timestamptz not null default now(),
  -- one vote per user per entity per context
  unique (entity_id, voter_id, context)
);

create index idx_votes_entity
  on public.votes (entity_id, context);
create index idx_votes_voter
  on public.votes (voter_id);

alter table public.votes enable row level security;

create policy votes_select on public.votes
  for select using (true);          -- vote counts are public
create policy votes_insert on public.votes
  for insert with check (voter_id = auth.uid());
create policy votes_update on public.votes
  for update using (voter_id = auth.uid());
create policy votes_delete on public.votes
  for delete using (voter_id = auth.uid());


-- ============================================================
-- ENTITY VOTE SCORES VIEW
-- Wilson score lower bound: confidence-adjusted approval rating
-- Handles low vote counts gracefully
-- ============================================================
create or replace view public.entity_vote_scores as
select
  entity_id,
  entity_kind,
  context,
  count(*)                                    as total_votes,
  sum(case when value = 1 then 1 else 0 end) as upvotes,
  sum(case when value = -1 then 1 else 0 end) as downvotes,
  -- Wilson score lower bound (95% confidence)
  case when count(*) = 0 then 0 else
    round(
      (
        (sum(case when value = 1 then 1.0 else 0 end) / count(*))
        + 1.9208 / count(*)
        - 1.96 * sqrt(
            (sum(case when value = 1 then 1.0 else 0 end) / count(*))
            * (1 - (sum(case when value = 1 then 1.0 else 0 end) / count(*)))
            / count(*)
            + 0.9604 / (count(*) * count(*))
          )
      ) / (1 + 3.8416 / count(*))
    , 4)
  end as wilson_score
from public.votes
group by entity_id, entity_kind, context;


-- ============================================================
-- AWARD POINTS ON DOCUMENT CREATE
-- ============================================================
create or replace function private.award_points_on_document_create()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if TG_OP = 'INSERT' then
    perform public.award_points(
      new.owner_id,
      'content_created',
      new.id,
      'Document created: ' || new.title
    );
  end if;
  return new;
end;
$$;

create trigger trg_award_points_document
  after insert on public.documents
  for each row execute function private.award_points_on_document_create();


-- ============================================================
-- LEVEL VIEW: current level per profile
-- ============================================================
create or replace view public.profile_levels as
select
  cb.profile_id,
  cb.balance as xp,
  coalesce(
    (
      select max(lt.level)
      from public.level_thresholds lt
      where lt.xp_required <= cb.balance
    ), 1
  ) as current_level,
  coalesce(
    (
      select lt.label
      from public.level_thresholds lt
      where lt.xp_required <= cb.balance
      order by lt.level desc
      limit 1
    ), 'Newcomer'
  ) as level_label,
  -- XP needed for next level
  (
    select lt.xp_required
    from public.level_thresholds lt
    where lt.xp_required > cb.balance
    order by lt.level asc
    limit 1
  ) as xp_for_next_level
from public.currency_balances cb
where cb.code = 'XP';


-- ============================================================
-- GRANTS
-- ============================================================
grant usage on schema public to anon, authenticated;

grant select on public.currencies         to anon, authenticated;
grant select on public.point_kinds        to anon, authenticated;
grant select on public.point_rules        to authenticated;
grant select on public.level_thresholds   to anon, authenticated;
grant select on public.currency_balances  to authenticated;
grant select on public.profile_levels     to authenticated;
grant select on public.entity_vote_scores to anon, authenticated;

grant select on public.votes to anon, authenticated;
grant insert, update, delete on public.votes to authenticated;

-- ledger: read own, writes via functions only
grant select on public.currency_ledger to authenticated;

grant execute on function public.award_points(uuid, text, uuid, text)
  to authenticated;
grant execute on function public.spend_points(uuid, text, numeric, text, uuid, text)
  to authenticated;