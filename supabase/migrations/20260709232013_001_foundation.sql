-- supabase/migrations/[timestamp]_001_foundation.sql

create extension if not exists pgcrypto;
create extension if not exists postgis;
create extension if not exists pg_trgm;
create extension if not exists unaccent;
create schema if not exists private;

create or replace function private.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;

-- stable enums
create type visibility_level as enum
  ('private','restricted','unlisted','public');
create type acl_role as enum ('owner','admin','editor','viewer');
create type principal_type as enum ('user','group');
create type age_bracket as enum
  ('minor_under13','minor_13_17','adult_18_plus');
create type notification_level as enum
  ('all','major','mentions','none');
create type group_role as enum ('owner','admin','member');

-- entity kinds (lookup table, not enum — this grows)
create table public.entity_kinds (
  code text primary key,
  label text not null,
  is_active bool not null default true
);

insert into public.entity_kinds (code, label) values
  ('folder','Folder'), ('document','Document'),
  ('section','Section'), ('document_item','Document Item'),
  ('profile','Profile'), ('group','Group'),
  ('conversation','Conversation'), ('goal','Goal'),
  ('form','Form'), ('assessment','Assessment'),
  ('credential','Credential'), ('showcase','Showcase'),
  ('source','Source'), ('template','Template'),
  ('resource','Resource'), ('appeal','Appeal'),
  ('facilitation_rule_set','Facilitation Rule Set'),
  ('facilitation_rule','Facilitation Rule'),
  ('requirement_set','Requirement Set'),
  ('requirement_definition','Requirement Definition'),
  ('workflow_definition','Workflow Definition'),
  ('workflow_instance','Workflow Instance');

-- system settings (configurable constants, not hardcoded)
create table public.system_settings (
  key text primary key,
  value jsonb not null,
  description text,
  updated_at timestamptz not null default now()
);

insert into public.system_settings (key, value, description) values
  ('max_folder_depth', '15',
   'Maximum folder nesting depth'),
  ('job_stall_timeout_minutes', '5',
   'Minutes before claimed job is reclaimed'),
  ('notification_daily_limit', '100',
   'Max notifications per user per day'),
  ('facilitation_sigmoid_divisor', '500',
   'Normalization curve divisor');

-- feature flags (all V1.5+ features start disabled)
create table public.feature_flags (
  name text primary key,
  description text,
  is_enabled bool not null default false,
  rollout_percent int not null default 0
    check (rollout_percent between 0 and 100),
  updated_at timestamptz not null default now()
);

create table public.feature_flag_members (
  feature_name text not null
    references public.feature_flags(name) on delete cascade,
  profile_id uuid not null,
  added_at timestamptz not null default now(),
  primary key (feature_name, profile_id)
);

insert into public.feature_flags (name, description) values
  ('forms','Form creation'),
  ('templates','Template forking'),
  ('showcases','Portfolio showcases'),
  ('goals','Goal tracking'),
  ('training_scenarios','Phishing training'),
  ('requirements','T&C requirements'),
  ('marketplace','Marketplace'),
  ('blockchain','Chain attestation'),
  ('vault','Local vault'),
  ('games','Enrichment games'),
  ('resources','Resource sharing'),
  ('demographics','Demographic groups'),
  ('ai_features','AI assistance');

create or replace function public.feature_enabled(
  p_feature text,
  p_profile_id uuid default null
) returns bool language plpgsql security definer
set search_path = '' as $$
declare v_flag public.feature_flags;
begin
  select * into v_flag from public.feature_flags where name = p_feature;
  if v_flag is null or not v_flag.is_enabled then return false; end if;
  if v_flag.rollout_percent = 100 then return true; end if;
  if p_profile_id is not null then
    if exists (select 1 from public.feature_flag_members
               where feature_name = p_feature
               and profile_id = p_profile_id) then
      return true;
    end if;
    if v_flag.rollout_percent > 0 then
      return (abs(hashtext(p_profile_id::text || p_feature)) % 100)
        < v_flag.rollout_percent;
    end if;
  end if;
  return false;
end;

$$;

grant select on public.entity_kinds to anon, authenticated;
grant select on public.system_settings to anon, authenticated;
grant select on public.feature_flags to anon, authenticated;
grant execute on function public.feature_enabled(text, uuid) to anon, authenticated;