-- ============================================================
-- TAG SEARCH, USAGE, MERGE
-- ============================================================

-- has_access() expects table names; search_index stores entity kinds.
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
) language sql stable security definer
set search_path = '' as $$
  select
    si.entity_id, si.entity_kind, si.owner_id,
    si.title, si.body, si.visibility,
    ts_rank(si.fts, websearch_to_tsquery('english', p_query)) as rank
  from public.search_index si
  where si.fts @@ websearch_to_tsquery('english', p_query)
    and (p_kinds is null or si.entity_kind = any(p_kinds))
    and (
      si.visibility in ('public', 'unlisted')
      or si.owner_id = auth.uid()
      or private.can_access_entity(si.entity_kind, si.entity_id, 'viewer')
    )
  order by rank desc
  limit  p_limit
  offset p_offset;
$$;


-- Tags visible to the caller on one entity, as jsonb (used by several RPCs).
create or replace function private.visible_entity_tags(p_entity_id uuid)
returns jsonb language sql stable security definer
set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'tag_id', t.id, 'code', t.code, 'label', t.label,
    'category', t.category, 'color', t.color, 'scope', t.scope
  ) order by t.label), '[]'::jsonb)
  from public.entity_tags et
  join public.tags t on t.id = et.tag_id
  where et.entity_id = p_entity_id
    and t.is_active
    and private.tag_visible(t.scope, t.created_by, t.visibility,
                            t.scope_entity_kind, t.scope_entity_id);
$$;


-- ============================================================
-- SEARCH BY TAGS
-- p_match: 'all' = entity must carry every selected tag, 'any' = at least one.
-- p_include_children expands each selected tag to its sub-tags.
-- ============================================================
create or replace function public.search_by_tags(
  p_tag_ids          uuid[],
  p_match            text    default 'all',
  p_include_children bool    default true,
  p_query            text    default null,
  p_kinds            text[]  default null,
  p_limit            int     default 30,
  p_offset           int     default 0
) returns table (
  entity_id   uuid,
  entity_kind text,
  owner_id    uuid,
  title       text,
  body        text,
  visibility  visibility_level,
  updated_at  timestamptz,
  matched     int,
  tags        jsonb
) language sql stable security definer
set search_path = '' as $$
  with recursive
  selected as (
    select t.id
    from public.tags t
    where t.id = any(p_tag_ids)
      and t.is_active
      and private.tag_visible(t.scope, t.created_by, t.visibility,
                              t.scope_entity_kind, t.scope_entity_id)
  ),
  expanded (root, id, depth) as (
    select id, id, 0 from selected
    union
    select e.root,
           case when r.relationship = 'parent' then r.to_tag_id else r.from_tag_id end,
           e.depth + 1
    from expanded e
    join public.tag_relationships r
      on (r.relationship = 'parent' and r.from_tag_id = e.id)
      or (r.relationship = 'child'  and r.to_tag_id   = e.id)
    where p_include_children and e.depth < 5
  ),
  -- tagged blocks count toward their parent document
  hits as (
    select coalesce(di.document_id, et.entity_id) as entity_id,
           count(distinct x.root)::int as matched
    from expanded x
    join public.tags t on t.id = x.id
    join public.entity_tags et on et.tag_id = x.id
    left join public.document_items di
      on et.entity_kind = 'document_item' and di.id = et.entity_id and di.deleted_at is null
    where t.is_active
      and private.tag_visible(t.scope, t.created_by, t.visibility,
                              t.scope_entity_kind, t.scope_entity_id)
    group by 1
  )
  select
    si.entity_id, si.entity_kind, si.owner_id, si.title, si.body,
    si.visibility, si.updated_at, h.matched,
    private.visible_entity_tags(si.entity_id)
  from hits h
  join public.search_index si on si.entity_id = h.entity_id
  where (p_match = 'any' or h.matched = (select count(*) from selected))
    and (p_kinds is null or si.entity_kind = any(p_kinds))
    and (coalesce(trim(p_query), '') = ''
         or si.fts @@ websearch_to_tsquery('english', p_query))
    and (
      si.owner_id = auth.uid()
      or si.visibility in ('public','unlisted')
      or private.can_access_entity(si.entity_kind, si.entity_id, 'viewer')
    )
  order by h.matched desc, si.updated_at desc
  limit p_limit offset p_offset;
$$;


-- ============================================================
-- TAG USAGE — every entity (incl. unindexed kinds) carrying a tag
-- ============================================================
create or replace function public.get_tag_usage(
  p_tag_id uuid,
  p_limit  int default 50
) returns table (
  entity_id   uuid,
  entity_kind text,
  title       text,
  link_id     uuid,       -- entity to navigate to (parent document for blocks)
  link_kind   text,
  added_by    uuid,
  added_at    timestamptz
) language sql stable security definer
set search_path = '' as $$
  select
    et.entity_id,
    et.entity_kind,
    coalesce(
      si.title,
      case when et.entity_kind = 'document_item'
        then d.title || ' › ' || di.type end,
      g.name,
      et.entity_kind
    ),
    coalesce(di.document_id, et.entity_id),
    case when et.entity_kind = 'document_item' then 'document' else et.entity_kind end,
    et.added_by,
    et.added_at
  from public.entity_tags et
  join public.tags t on t.id = et.tag_id
  left join public.search_index si   on si.entity_id = et.entity_id
  left join public.document_items di on et.entity_kind = 'document_item' and di.id = et.entity_id
  left join public.documents d       on d.id = di.document_id
  left join public.groups g          on et.entity_kind = 'group' and g.id = et.entity_id
  where et.tag_id = p_tag_id
    and private.tag_visible(t.scope, t.created_by, t.visibility,
                            t.scope_entity_kind, t.scope_entity_id)
    and (
      si.visibility in ('public','unlisted')
      or si.owner_id = auth.uid()
      or (et.entity_kind = 'group' and g.visibility in ('public','unlisted'))
      or private.can_access_entity(et.entity_kind, et.entity_id, 'viewer')
    )
  order by et.added_at desc
  limit p_limit;
$$;


-- ============================================================
-- MERGE TAGS — move every application of source onto target, then delete source.
-- Source must be the caller's own non-platform tag. Target must be global,
-- the caller's own tag in the same scope, or a local tag in the same context.
-- ============================================================
create or replace function public.merge_tags(
  p_source uuid,
  p_target uuid
) returns int language plpgsql security definer
set search_path = '' as $$
declare
  s       public.tags;
  t       public.tags;
  v_moved int;
begin
  select * into s from public.tags where id = p_source;
  select * into t from public.tags where id = p_target;

  if s.id is null or t.id is null
     or not private.tag_visible(t.scope, t.created_by, t.visibility,
                                t.scope_entity_kind, t.scope_entity_id) then
    raise exception 'Tag not found';
  end if;
  if s.id = t.id then
    raise exception 'Cannot merge a tag into itself';
  end if;
  if s.created_by is distinct from auth.uid() or s.is_platform then
    raise exception 'You can only merge tags you created';
  end if;
  if not (
    t.scope = 'global'
    or (t.scope = s.scope and s.scope in ('personal','private') and t.created_by = auth.uid())
    or (t.scope = 'local' and s.scope = 'local' and t.scope_entity_id = s.scope_entity_id)
  ) then
    raise exception 'Target must be a global tag, one of your tags in the same scope, or a local tag in the same context';
  end if;

  insert into public.entity_tags (tag_id, entity_id, entity_kind, added_by, added_at)
  select p_target, entity_id, entity_kind, added_by, added_at
  from public.entity_tags where tag_id = p_source
  on conflict (tag_id, entity_id) do nothing;
  get diagnostics v_moved = row_count;

  -- keep the old names searchable, but only on tags the caller owns
  if t.created_by = auth.uid() then
    insert into public.tag_synonyms (tag_id, synonym, created_by)
    select p_target, x.syn, auth.uid()
    from (
      select synonym as syn from public.tag_synonyms where tag_id = p_source
      union select s.label
      union select s.code
    ) x
    where lower(x.syn) not in (lower(t.label), lower(t.code))
    on conflict (tag_id, synonym) do nothing;
  end if;

  insert into public.tag_relationships (from_tag_id, to_tag_id, relationship, created_by)
  select f, tt, r.relationship, r.created_by
  from public.tag_relationships r,
       lateral (select
         case when r.from_tag_id = p_source then p_target else r.from_tag_id end as f,
         case when r.to_tag_id   = p_source then p_target else r.to_tag_id   end as tt) m
  where (r.from_tag_id = p_source or r.to_tag_id = p_source)
    and m.f <> m.tt
  on conflict do nothing;

  delete from public.tags where id = p_source;
  return v_moved;
end;
$$;

grant execute on function public.search_by_tags(uuid[], text, bool, text, text[], int, int) to authenticated;
grant execute on function public.get_tag_usage(uuid, int) to authenticated;
grant execute on function public.merge_tags(uuid, uuid) to authenticated;
