-- ============================================================
-- TAG CATEGORIES
-- Controlled vocabulary for organizing tags by purpose.
-- ============================================================
create table public.tag_categories (
  code        text primary key,
  label       text not null,
  description text,
  color       text,
  icon        text,
  is_active   bool not null default true,
  created_at  timestamptz not null default now()
);

insert into public.tag_categories (code, label, description, color, icon) values
  ('topic',      'Topic',       'Subject matter tags',
   '#3b82f6', '📚'),
  ('skill',      'Skill',       'Competencies and abilities',
   '#10b981', '🎯'),
  ('type',       'Type',        'Content format or document type',
   '#8b5cf6', '📄'),
  ('status',     'Status',      'State of work or content',
   '#f59e0b', '🏷'),
  ('quality',    'Quality',     'Content quality signals',
   '#ef4444', '⭐'),
  ('audience',   'Audience',    'Who this is for',
   '#06b6d4', '👥'),
  ('location',   'Location',    'Geographic or community context',
   '#84cc16', '📍'),
  ('time',       'Time',        'Temporal context',
   '#f97316', '🕐'),
  ('language',   'Language',    'Human or programming language',
   '#ec4899', '🌐'),
  ('custom',     'Custom',      'User-defined tags',
   '#6b7280', '✨');


-- ============================================================
-- TAGS
-- The canonical tag registry.
-- Tags are entities so they can be followed, cited,
-- and appear in search.
-- ============================================================
create table public.tags (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,    -- url-safe slug, e.g. "machine-learning"
  label       text not null,           -- display name, e.g. "Machine Learning"
  description text,
  category    text not null default 'topic'
    references public.tag_categories(code),
  color       text,                    -- overrides category color
  icon        text,
  -- who created it
  created_by  uuid references public.profiles(id),
  is_platform bool not null default false,
                                        -- platform tags visible to all
                                        -- cannot be deleted by users
  visibility  visibility_level not null default 'public',
  -- usage count (denormalized, updated by trigger)
  usage_count int not null default 0,
  is_active   bool not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger trg_tags_updated_at
  before update on public.tags
  for each row execute function private.set_updated_at();

create index idx_tags_code     on public.tags (code);
create index idx_tags_category on public.tags (category, is_active);
create index idx_tags_usage    on public.tags (usage_count desc)
  where is_active = true;

-- fts on tags for search
create index idx_tags_fts on public.tags
  using gin (to_tsvector('english', coalesce(label,'') || ' ' || coalesce(description,'')));

alter table public.tags enable row level security;

create policy tags_select on public.tags
  for select using (
    is_active = true
    and (visibility in ('public','unlisted') or created_by = auth.uid())
  );
create policy tags_insert on public.tags
  for insert with check (created_by = auth.uid());
create policy tags_update on public.tags
  for update using (
    created_by = auth.uid()
    and is_platform = false
  );
create policy tags_delete on public.tags
  for delete using (
    created_by = auth.uid()
    and is_platform = false
  );


-- ============================================================
-- ENTITY TAGS
-- Applies a tag to any entity.
-- PLAIN TABLE — not an entity (high volume join).
-- ============================================================
create table public.entity_tags (
  tag_id      uuid not null references public.tags(id) on delete cascade,
  entity_id   uuid not null references public.entities(id) on delete cascade,
  entity_kind text not null,
  added_by    uuid references public.profiles(id),
  added_at    timestamptz not null default now(),
  primary key (tag_id, entity_id)
);

create index idx_entity_tags_entity
  on public.entity_tags (entity_id);
create index idx_entity_tags_tag
  on public.entity_tags (tag_id);
create index idx_entity_tags_kind
  on public.entity_tags (entity_kind, tag_id);

alter table public.entity_tags enable row level security;

create policy entity_tags_select on public.entity_tags
  for select using (true);

create policy entity_tags_insert on public.entity_tags
  for insert with check (
    added_by = auth.uid()
    -- must be able to view the entity to tag it
    and private.has_access(entity_kind, entity_id, 'viewer')
  );

create policy entity_tags_delete on public.entity_tags
  for delete using (
    added_by = auth.uid()
    or private.has_access(entity_kind, entity_id, 'editor')
  );


-- ============================================================
-- UPDATE USAGE COUNT ON ENTITY TAGS CHANGE
-- ============================================================
create or replace function private.sync_tag_usage_count()
returns trigger language plpgsql security definer
set search_path = '' as $$
declare
  v_tag_id uuid := coalesce(new.tag_id, old.tag_id);
begin
  update public.tags
  set usage_count = (
    select count(*) from public.entity_tags
    where tag_id = v_tag_id
  )
  where id = v_tag_id;
  return coalesce(new, old);
end;
$$;

create trigger trg_sync_tag_usage
  after insert or delete on public.entity_tags
  for each row execute function private.sync_tag_usage_count();


-- ============================================================
-- TAG SYNONYMS
-- Multiple labels that resolve to the same canonical tag.
-- e.g. "js" → "javascript", "ML" → "machine-learning"
-- ============================================================
create table public.tag_synonyms (
  id          uuid primary key default gen_random_uuid(),
  tag_id      uuid not null references public.tags(id) on delete cascade,
  synonym     text not null unique,    -- the alternate label/code
  created_by  uuid references public.profiles(id),
  created_at  timestamptz not null default now()
);

create index idx_tag_synonyms_tag     on public.tag_synonyms (tag_id);
create index idx_tag_synonyms_synonym on public.tag_synonyms (synonym);

alter table public.tag_synonyms enable row level security;

create policy tag_synonyms_select on public.tag_synonyms
  for select using (true);
create policy tag_synonyms_insert on public.tag_synonyms
  for insert with check (
    created_by = auth.uid()
    and exists (
      select 1 from public.tags t
      where t.id = tag_id and t.created_by = auth.uid()
    )
  );


-- ============================================================
-- TAG RELATIONSHIPS
-- Hierarchical and associative relationships between tags.
-- ============================================================
create table public.tag_relationships (
  id              uuid primary key default gen_random_uuid(),
  from_tag_id     uuid not null references public.tags(id) on delete cascade,
  to_tag_id       uuid not null references public.tags(id) on delete cascade,
  relationship    text not null check (relationship in (
    'parent',       -- from is a parent of to (to is more specific)
    'child',        -- from is a child of to (from is more specific)
    'related',      -- loosely associated
    'opposite',     -- antonym / opposing concept
    'alias',        -- essentially the same concept (stronger than synonym)
    'requires'      -- from requires to also be present
  )),
  created_by      uuid references public.profiles(id),
  created_at      timestamptz not null default now(),
  unique (from_tag_id, to_tag_id, relationship),
  check (from_tag_id != to_tag_id)
);

create index idx_tag_relationships_from
  on public.tag_relationships (from_tag_id, relationship);
create index idx_tag_relationships_to
  on public.tag_relationships (to_tag_id, relationship);

alter table public.tag_relationships enable row level security;

create policy tag_relationships_select on public.tag_relationships
  for select using (true);
create policy tag_relationships_insert on public.tag_relationships
  for insert with check (created_by = auth.uid());
create policy tag_relationships_delete on public.tag_relationships
  for delete using (created_by = auth.uid());


-- ============================================================
-- TAG SEARCH FUNCTION
-- Full-text + prefix search across tags and synonyms.
-- Returns canonical tags, deduplicated.
-- ============================================================
create or replace function public.search_tags(
  p_query    text,
  p_category text    default null,
  p_limit    int     default 20
) returns table (
  id          uuid,
  code        text,
  label       text,
  description text,
  category    text,
  color       text,
  icon        text,
  usage_count int,
  matched_via text        -- 'label' | 'synonym'
) language sql security definer
set search_path = '' as $$
  -- match on tag label / description
  select distinct on (t.id)
    t.id, t.code, t.label, t.description,
    t.category, t.color, t.icon, t.usage_count,
    'label' as matched_via
  from public.tags t
  where t.is_active = true
    and t.visibility in ('public','unlisted')
    and (p_category is null or t.category = p_category)
    and (
      t.code  ilike '%' || p_query || '%'
      or t.label ilike '%' || p_query || '%'
      or to_tsvector('english', coalesce(t.label,'') || ' ' || coalesce(t.description,''))
         @@ websearch_to_tsquery('english', p_query)
    )

  union

  -- match on synonyms — resolve to canonical tag
  select distinct on (t.id)
    t.id, t.code, t.label, t.description,
    t.category, t.color, t.icon, t.usage_count,
    'synonym' as matched_via
  from public.tag_synonyms ts
  join public.tags t on t.id = ts.tag_id
  where t.is_active = true
    and (p_category is null or t.category = p_category)
    and ts.synonym ilike '%' || p_query || '%'

  order by usage_count desc
  limit p_limit;
$$;


-- ============================================================
-- GET TAGS FOR ENTITY
-- ============================================================
create or replace function public.get_entity_tags(
  p_entity_id uuid
) returns table (
  tag_id      uuid,
  code        text,
  label       text,
  category    text,
  color       text,
  icon        text,
  added_by    uuid,
  added_at    timestamptz
) language sql security definer
set search_path = '' as $$
  select
    t.id, t.code, t.label,
    t.category, t.color, t.icon,
    et.added_by, et.added_at
  from public.entity_tags et
  join public.tags t on t.id = et.tag_id
  where et.entity_id = p_entity_id
    and t.is_active  = true
  order by et.added_at;
$$;


-- ============================================================
-- GET RELATED TAGS
-- Returns tags related to a given tag via relationships
-- and co-occurrence on entities.
-- ============================================================
create or replace function public.get_related_tags(
  p_tag_id uuid,
  p_limit  int default 10
) returns table (
  id          uuid,
  code        text,
  label       text,
  category    text,
  color       text,
  relationship text,
  co_occurrences bigint
) language sql security definer
set search_path = '' as $$
  -- explicit relationships
  select
    t.id, t.code, t.label, t.category, t.color,
    tr.relationship,
    0::bigint as co_occurrences
  from public.tag_relationships tr
  join public.tags t on t.id = case
    when tr.from_tag_id = p_tag_id then tr.to_tag_id
    else tr.from_tag_id
  end
  where (tr.from_tag_id = p_tag_id or tr.to_tag_id = p_tag_id)
    and t.is_active = true

  union all

  -- co-occurrence: tags that appear on the same entities
  select
    t.id, t.code, t.label, t.category, t.color,
    'co-occurs' as relationship,
    count(*) as co_occurrences
  from public.entity_tags et1
  join public.entity_tags et2 on et2.entity_id = et1.entity_id
    and et2.tag_id != p_tag_id
  join public.tags t on t.id = et2.tag_id
  where et1.tag_id  = p_tag_id
    and t.is_active = true
  group by t.id, t.code, t.label, t.category, t.color

  order by co_occurrences desc, relationship
  limit p_limit;
$$;


-- ============================================================
-- SEED PLATFORM TAGS
-- ============================================================
insert into public.tags (code, label, category, is_platform, color) values
  -- topics
  ('technology',       'Technology',        'topic',   true, '#3b82f6'),
  ('science',          'Science',           'topic',   true, '#10b981'),
  ('health',           'Health',            'topic',   true, '#ef4444'),
  ('education',        'Education',         'topic',   true, '#f59e0b'),
  ('community',        'Community',         'topic',   true, '#8b5cf6'),
  ('resources',        'Resources',         'topic',   true, '#06b6d4'),
  ('governance',       'Governance',        'topic',   true, '#6b7280'),
  -- quality
  ('well-researched',  'Well Researched',   'quality', true, '#10b981'),
  ('needs-review',     'Needs Review',      'quality', true, '#f59e0b'),
  ('work-in-progress', 'Work in Progress',  'quality', true, '#f97316'),
  ('verified',         'Verified',          'quality', true, '#10b981'),
  -- type
  ('guide',            'Guide',             'type',    true, '#3b82f6'),
  ('reference',        'Reference',         'type',    true, '#8b5cf6'),
  ('discussion',       'Discussion',        'type',    true, '#06b6d4'),
  ('announcement',     'Announcement',      'type',    true, '#f59e0b'),
  ('template',         'Template',          'type',    true, '#ec4899'),
  -- status
  ('draft',            'Draft',             'status',  true, '#6b7280'),
  ('published',        'Published',         'status',  true, '#10b981'),
  ('archived',         'Archived',          'status',  true, '#9ca3af'),
  ('pinned',           'Pinned',            'status',  true, '#f59e0b');


-- ============================================================
-- SYNC TAGS INTO SEARCH INDEX
-- ============================================================
create or replace function private.sync_tag_search()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if TG_OP = 'DELETE' or
     (TG_OP = 'UPDATE' and not new.is_active) then
    delete from public.search_index where entity_id = old.id;
    return coalesce(new, old);
  end if;

  insert into public.search_index (
    entity_id, entity_kind, owner_id,
    title, body, tags, visibility
  ) values (
    new.id, 'tag', new.created_by,
    new.label, new.description,
    array[new.code, new.category],
    new.visibility
  )
  on conflict (entity_id) do update set
    title      = excluded.title,
    body       = excluded.body,
    tags       = excluded.tags,
    visibility = excluded.visibility,
    updated_at = now();

  return new;
end;
$$;

create trigger trg_sync_tag_search
  after insert or update or delete on public.tags
  for each row execute function private.sync_tag_search();


-- ============================================================
-- UPDATE SEARCH INDEX TAGS COLUMN WHEN ENTITY TAGGED
-- ============================================================
create or replace function private.sync_entity_search_tags()
returns trigger language plpgsql security definer
set search_path = '' as $$
declare
  v_entity_id uuid := coalesce(new.entity_id, old.entity_id);
begin
  update public.search_index
  set tags = (
    select array_agg(t.code order by t.code)
    from public.entity_tags et
    join public.tags t on t.id = et.tag_id
    where et.entity_id = v_entity_id
      and t.is_active  = true
  )
  where entity_id = v_entity_id;
  return coalesce(new, old);
end;
$$;

create trigger trg_sync_entity_search_tags
  after insert or delete on public.entity_tags
  for each row execute function private.sync_entity_search_tags();


-- ============================================================
-- GRANTS
-- ============================================================
grant usage on schema public to anon, authenticated;

grant select on public.tag_categories      to anon, authenticated;
grant select on public.tags                to anon, authenticated;
grant insert, update, delete on public.tags to authenticated;
grant select on public.entity_tags         to anon, authenticated;
grant insert, delete on public.entity_tags to authenticated;
grant select on public.tag_synonyms        to anon, authenticated;
grant insert, delete on public.tag_synonyms to authenticated;
grant select on public.tag_relationships   to anon, authenticated;
grant insert, delete on public.tag_relationships to authenticated;

grant execute on function public.search_tags(text, text, int)
  to anon, authenticated;
grant execute on function public.get_entity_tags(uuid)
  to authenticated;
grant execute on function public.get_related_tags(uuid, int)
  to authenticated;