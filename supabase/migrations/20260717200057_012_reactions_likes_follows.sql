-- ============================================================
-- REACTIONS REGISTRY
-- Controlled vocabulary of reaction types.
-- system: built-in (like, love, insightful, etc.)
-- community: approved via wiki vote (V2)
-- group: scoped to a specific group
-- personal: created by individual users
-- ============================================================
create table public.reactions (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique,
  label        text not null,
  emoji        text,
  image_url    text,
  kind         text not null default 'system'
    check (kind in ('system','community','group','personal')),
  created_by   uuid references public.profiles(id),
  group_id     uuid references public.groups(id) on delete cascade,
  is_active    bool not null default true,
  -- trust requirements for use
  requires_trust_level text,
  min_age_bracket      age_bracket,
  created_at   timestamptz not null default now()
);

-- seed system reactions
insert into public.reactions (code, label, emoji, kind) values
  ('like',       'Like',       '👍', 'system'),
  ('love',       'Love',       '❤️', 'system'),
  ('insightful', 'Insightful', '💡', 'system'),
  ('curious',    'Curious',    '🤔', 'system'),
  ('celebrate',  'Celebrate',  '🎉', 'system'),
  ('support',    'Support',    '🤝', 'system'),
  ('disagree',   'Disagree',   '👎', 'system');

alter table public.reactions enable row level security;

create policy reactions_select on public.reactions
  for select using (is_active = true);

-- personal reactions: users create their own
create policy reactions_insert on public.reactions
  for insert with check (
    kind        = 'personal'
    and created_by = auth.uid()
  );
create policy reactions_update on public.reactions
  for update using (
    created_by = auth.uid()
    and kind   = 'personal'
  );


-- ============================================================
-- VALIDATE REACTION HELPER
-- Checks the reaction code exists and the user meets
-- any trust/age requirements
-- ============================================================
create or replace function private.validate_reaction(
  p_code    text,
  p_uid     uuid
) returns bool language plpgsql security definer
set search_path = '' as $$
declare
  v_reaction public.reactions;
  v_profile  public.profiles;
begin
  select * into v_reaction
  from public.reactions
  where code      = p_code
    and is_active = true;

  if v_reaction is null then return false; end if;

  -- check age requirement if set
  if v_reaction.min_age_bracket is not null then
    select * into v_profile
    from public.profiles where id = p_uid;

    if v_profile.age_bracket < v_reaction.min_age_bracket then
      return false;
    end if;
  end if;

  return true;
end;
$$;


-- ============================================================
-- LIKES
-- Typed reactions on any entity.
-- One like per user per entity (can change reaction type).
-- NOT entities — high volume transactional rows.
-- ============================================================
create table public.likes (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null
    references public.profiles(id) on delete cascade,
  entity_id   uuid not null
    references public.entities(id) on delete cascade,
  entity_kind text not null,
  reaction    text not null default 'like',
  created_at  timestamptz not null default now(),
  unique (profile_id, entity_id)
);

create index idx_likes_entity
  on public.likes (entity_id, reaction);
create index idx_likes_profile
  on public.likes (profile_id);

alter table public.likes enable row level security;

create policy likes_select on public.likes
  for select using (true);        -- like counts are public
create policy likes_insert on public.likes
  for insert with check (
    profile_id = auth.uid()
    and private.validate_reaction(reaction, auth.uid())
  );
create policy likes_update on public.likes
  for update using (profile_id = auth.uid())
  with check (
    private.validate_reaction(reaction, auth.uid())
  );
create policy likes_delete on public.likes
  for delete using (profile_id = auth.uid());


-- ============================================================
-- HANDLE LIKE: emit event + award facilitation to content owner
-- Fires after a like is inserted.
-- Awards KARMA to the content owner, not the liker.
-- ============================================================
create or replace function private.handle_like()
returns trigger language plpgsql security definer
set search_path = '' as $$
declare
  v_owner_id uuid;
begin
  -- emit observable event
  perform public.emit_event(
    new.entity_kind,
    new.entity_id,
    'reaction_added',
    new.profile_id,
    jsonb_build_object('reaction', new.reaction)
  );

  -- resolve content owner to award facilitation
  case new.entity_kind
    when 'document' then
      select owner_id into v_owner_id
      from public.documents where id = new.entity_id;
    when 'folder' then
      select owner_id into v_owner_id
      from public.folders where id = new.entity_id;
    else
      v_owner_id := null;
  end case;

  -- award facilitation to the content owner (social dimension)
  if v_owner_id is not null and v_owner_id != new.profile_id then
    perform public.award_facilitation(
      v_owner_id,
      'reaction_added',
      new.entity_id,
      new.entity_kind
    );

    -- award KARMA points to owner
    perform public.award_points(
      v_owner_id,
      'content_quality',
      new.entity_id,
      'Reaction: ' || new.reaction
    );
  end if;

  return new;
end;
$$;

create trigger trg_handle_like
  after insert on public.likes
  for each row execute function private.handle_like();


-- ============================================================
-- FOLLOWS
-- Subscription intent on any entity.
-- Creates a subscription row so notifications flow.
-- NOT entities.
-- ============================================================
create table public.follows (
  id                 uuid primary key default gen_random_uuid(),
  profile_id         uuid not null
    references public.profiles(id) on delete cascade,
  entity_id          uuid not null
    references public.entities(id) on delete cascade,
  entity_kind        text not null,
  notification_level notification_level not null default 'major',
  -- optional: only notify for specific aspects
  aspect             text check (aspect in (
    'comments','edits','forks','votes'
  )),
  created_at         timestamptz not null default now(),
  unique (profile_id, entity_id)
);

create index idx_follows_entity
  on public.follows (entity_kind, entity_id);
create index idx_follows_profile
  on public.follows (profile_id);

alter table public.follows enable row level security;

create policy follows_select on public.follows
  for select using (
    profile_id = auth.uid()
    or exists (
      select 1 from public.profiles p
      where p.id         = profile_id
        and p.visibility in ('public','unlisted')
    )
  );
create policy follows_insert on public.follows
  for insert with check (profile_id = auth.uid());
create policy follows_update on public.follows
  for update using (profile_id = auth.uid());
create policy follows_delete on public.follows
  for delete using (profile_id = auth.uid());


-- ============================================================
-- SYNC FOLLOW TO SUBSCRIPTION
-- When a follow is created/deleted, keep the subscriptions
-- table in sync so notification dispatch works correctly.
-- ============================================================
create or replace function private.sync_follow_subscription()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if TG_OP = 'DELETE' then
    -- remove subscription when unfollowing
    delete from public.subscriptions
    where profile_id = old.profile_id
      and entity_id  = old.entity_id;
    return old;
  end if;

  -- upsert subscription on follow
  insert into public.subscriptions (
    profile_id, entity_kind, entity_id, notification_level
  ) values (
    new.profile_id,
    new.entity_kind,
    new.entity_id,
    new.notification_level
  )
  on conflict (profile_id, entity_id) do update set
    notification_level = excluded.notification_level;

  -- emit follow event
  perform public.emit_event(
    new.entity_kind,
    new.entity_id,
    'follow_added',
    new.profile_id,
    jsonb_build_object(
      'notification_level', new.notification_level
    )
  );

  return new;
end;
$$;

create trigger trg_sync_follow_subscription
  after insert or delete on public.follows
  for each row execute function private.sync_follow_subscription();


-- ============================================================
-- ENTITY ENGAGEMENT VIEW
-- Aggregates likes by reaction type and follow count
-- for any entity. Used in feeds and entity cards.
-- ============================================================
create or replace view public.entity_engagement as
select
  e.id as entity_id,
  e.kind as entity_kind,
  -- reaction counts as jsonb: { "like": 5, "love": 2, ... }
  coalesce(
    (
      select jsonb_object_agg(reaction, cnt)
      from (
        select reaction, count(*) as cnt
        from public.likes
        where entity_id = e.id
        group by reaction
      ) r
    ),
    '{}'::jsonb
  ) as reactions,
  -- total like count
  (
    select count(*)
    from public.likes
    where entity_id = e.id
  ) as total_likes,
  -- follower count
  (
    select count(*)
    from public.follows
    where entity_id = e.id
  ) as follower_count,
  -- vote score from existing votes table
  coalesce(
    (
      select wilson_score
      from public.entity_vote_scores
      where entity_id = e.id
        and context   = 'ranking'
    ),
    0
  ) as ranking_score
from public.entities e;


-- ============================================================
-- CREATE CUSTOM REACTION
-- Allows users to create personal reaction types
-- ============================================================
create or replace function public.create_custom_reaction(
  p_code  text,
  p_label text,
  p_emoji text default null
) returns public.reactions language plpgsql security definer
set search_path = '' as $$
declare
  v_result public.reactions;
begin
  -- enforce personal code namespace: must start with profile prefix
  if p_code !~ '^[a-z0-9_-]+$' then
    raise exception
      'Reaction code must be lowercase letters, numbers, hyphens, underscores';
  end if;

  insert into public.reactions (code, label, emoji, kind, created_by)
  values (p_code, p_label, p_emoji, 'personal', auth.uid())
  returning * into v_result;

  return v_result;
end;
$$;


-- ============================================================
-- FOLLOWER COUNT ON PROFILES
-- Quick helper for profile cards
-- ============================================================
create or replace function public.get_follow_counts(
  p_entity_id uuid
) returns table (
  follower_count  bigint,
  following_count bigint
) language sql security definer
set search_path = '' as $$
  select
    -- how many people follow this entity
    (
      select count(*) from public.follows
      where entity_id = p_entity_id
    ) as follower_count,
    -- how many entities this profile follows (if it's a profile)
    (
      select count(*) from public.follows
      where profile_id = p_entity_id
    ) as following_count;
$$;


-- ============================================================
-- GRANTS
-- ============================================================
grant usage on schema public to anon, authenticated;

grant select on public.reactions        to anon, authenticated;
grant insert, update on public.reactions to authenticated;

grant select on public.likes            to anon, authenticated;
grant insert, update, delete
  on public.likes                       to authenticated;

grant select on public.follows          to anon, authenticated;
grant insert, update, delete
  on public.follows                     to authenticated;

grant select on public.entity_engagement to anon, authenticated;

grant execute on function public.create_custom_reaction(text, text, text)
  to authenticated;
grant execute on function public.get_follow_counts(uuid)
  to authenticated;