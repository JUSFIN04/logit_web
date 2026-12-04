-- ============================================================
-- TAG SCOPES
--   global   — shared vocabulary; anyone can see and apply
--   personal — owned by one user; visible to all, only owner applies
--   private  — only the owner can see the tag or its applications
--   local    — bound to a context entity (folder/group/document/calendar);
--              visible to and applicable by anyone with access to it
-- ============================================================

alter table public.tags
  add column scope text not null default 'global'
    check (scope in ('global','personal','private','local')),
  add column scope_entity_id   uuid references public.entities(id) on delete cascade,
  add column scope_entity_kind text;

alter table public.tags
  add constraint tags_local_scope_chk check (
    (scope = 'local') = (scope_entity_id is not null and scope_entity_kind is not null)
  );

-- codes are unique per namespace instead of globally
alter table public.tags drop constraint tags_code_key;
create unique index uq_tags_global_code on public.tags (code)
  where scope = 'global';
create unique index uq_tags_owner_code on public.tags (created_by, code)
  where scope in ('personal','private');
create unique index uq_tags_local_code on public.tags (scope_entity_id, code)
  where scope = 'local';
create index idx_tags_scope on public.tags (scope, created_by);
create index idx_tags_scope_entity on public.tags (scope_entity_id)
  where scope = 'local';

create or replace function private.tags_normalize_scope()
returns trigger language plpgsql
set search_path = '' as $$
begin
  if new.scope = 'private' then
    new.visibility := 'private';
  elsif new.visibility = 'private' then
    new.visibility := 'public';
  end if;
  if new.scope <> 'local' then
    new.scope_entity_id := null;
    new.scope_entity_kind := null;
  end if;
  return new;
end;
$$;

create trigger trg_tags_normalize_scope
  before insert or update on public.tags
  for each row execute function private.tags_normalize_scope();


-- ============================================================
-- ACCESS HELPERS
-- ============================================================

-- has_access() takes table names; entity_tags/tags store entity kinds.
create or replace function private.can_access_entity(
  p_kind text,
  p_id   uuid,
  p_role acl_role default 'viewer'
) returns bool language plpgsql stable security definer
set search_path = '' as $$
begin
  if auth.uid() is null or p_id is null then return false; end if;
  case p_kind
    when 'document'       then return private.has_access('documents', p_id, p_role);
    when 'folder'         then return private.has_access('folders', p_id, p_role);
    when 'calendar'       then return private.has_access('calendars', p_id, p_role);
    when 'section'        then return private.has_access('sections', p_id, p_role);
    when 'document_item'  then return private.has_access('document_items', p_id, p_role);
    when 'calendar_event' then return private.has_access('calendar_events', p_id, p_role);
    when 'group' then
      return case when p_role = 'viewer'
        then private.is_group_member(p_id)
        else private.is_group_admin(p_id)
      end;
    else return false;
  end case;
end;
$$;

create or replace function private.tag_visible(
  p_scope      text,
  p_created_by uuid,
  p_visibility public.visibility_level,
  p_scope_kind text,
  p_scope_id   uuid
) returns bool language sql stable security definer
set search_path = '' as $$
  select coalesce(case p_scope
    when 'private' then p_created_by = auth.uid()
    when 'local'   then p_created_by = auth.uid()
                        or private.can_access_entity(p_scope_kind, p_scope_id, 'viewer')
    else p_visibility in ('public','unlisted') or p_created_by = auth.uid()
  end, false);
$$;

create or replace function private.tag_can_apply(p_tag_id uuid)
returns bool language sql stable security definer
set search_path = '' as $$
  select coalesce((
    select case t.scope
      when 'global' then true
      when 'local'  then private.tag_visible(t.scope, t.created_by, t.visibility,
                                             t.scope_entity_kind, t.scope_entity_id)
      else t.created_by = auth.uid()
    end
    from public.tags t
    where t.id = p_tag_id and t.is_active
  ), false);
$$;


-- ============================================================
-- RLS
-- ============================================================
drop policy tags_select on public.tags;
drop policy tags_insert on public.tags;
drop policy tags_update on public.tags;

create policy tags_select on public.tags
  for select using (
    (is_active or created_by = auth.uid())
    and private.tag_visible(scope, created_by, visibility, scope_entity_kind, scope_entity_id)
  );
create policy tags_insert on public.tags
  for insert with check (
    created_by = auth.uid()
    and is_platform = false
    and (scope <> 'local'
         or private.can_access_entity(scope_entity_kind, scope_entity_id, 'viewer'))
  );
create policy tags_update on public.tags
  for update using (created_by = auth.uid() and is_platform = false)
  with check (
    created_by = auth.uid()
    and is_platform = false
    and (scope <> 'local'
         or private.can_access_entity(scope_entity_kind, scope_entity_id, 'viewer'))
  );

drop policy entity_tags_select on public.entity_tags;
drop policy entity_tags_insert on public.entity_tags;
drop policy entity_tags_delete on public.entity_tags;

-- applications are only visible when the tag itself is visible (tags RLS applies)
create policy entity_tags_select on public.entity_tags
  for select using (exists (select 1 from public.tags t where t.id = tag_id));
create policy entity_tags_insert on public.entity_tags
  for insert with check (
    added_by = auth.uid()
    and private.can_access_entity(entity_kind, entity_id, 'viewer')
    and private.tag_can_apply(tag_id)
  );
create policy entity_tags_delete on public.entity_tags
  for delete using (
    added_by = auth.uid()
    or private.can_access_entity(entity_kind, entity_id, 'editor')
  );

-- synonyms: unique per tag (private synonyms must not block others)
alter table public.tag_synonyms drop constraint tag_synonyms_synonym_key;
alter table public.tag_synonyms add constraint tag_synonyms_tag_synonym_key unique (tag_id, synonym);

drop policy tag_synonyms_select on public.tag_synonyms;
create policy tag_synonyms_select on public.tag_synonyms
  for select using (exists (select 1 from public.tags t where t.id = tag_id));
create policy tag_synonyms_delete on public.tag_synonyms
  for delete using (
    exists (select 1 from public.tags t where t.id = tag_id and t.created_by = auth.uid())
  );

drop policy tag_relationships_select on public.tag_relationships;
drop policy tag_relationships_insert on public.tag_relationships;
create policy tag_relationships_select on public.tag_relationships
  for select using (
    exists (select 1 from public.tags t where t.id = from_tag_id)
    and exists (select 1 from public.tags t where t.id = to_tag_id)
  );
create policy tag_relationships_insert on public.tag_relationships
  for insert with check (
    created_by = auth.uid()
    and exists (select 1 from public.tags t where t.id = from_tag_id and t.created_by = auth.uid())
    and exists (select 1 from public.tags t where t.id = to_tag_id)
  );


-- ============================================================
-- RPCs (security definer, so scope filtering is explicit)
-- ============================================================
drop function public.search_tags(text, text, int);

create function public.search_tags(
  p_query     text,
  p_category  text   default null,
  p_limit     int    default 20,
  p_scope_ids uuid[] default null   -- contexts whose local tags should be offered
) returns table (
  id              uuid,
  code            text,
  label           text,
  description     text,
  category        text,
  color           text,
  icon            text,
  usage_count     int,
  scope           text,
  scope_entity_id uuid,
  created_by      uuid,
  matched_via     text
) language sql stable security definer
set search_path = '' as $$
  select * from (
    select distinct on (m.id)
      m.id, m.code, m.label, m.description, m.category, m.color, m.icon,
      m.usage_count, m.scope, m.scope_entity_id, m.created_by, m.matched_via
    from (
      select t.*, 'label'::text as matched_via
      from public.tags t
      where t.code ilike '%' || p_query || '%'
         or t.label ilike '%' || p_query || '%'
         or to_tsvector('english', coalesce(t.label,'') || ' ' || coalesce(t.description,''))
            @@ websearch_to_tsquery('english', p_query)
      union all
      select t.*, 'synonym'::text
      from public.tag_synonyms ts
      join public.tags t on t.id = ts.tag_id
      where ts.synonym ilike '%' || p_query || '%'
    ) m
    where m.is_active
      and (p_category is null or m.category = p_category)
      and case m.scope
        when 'global' then m.visibility in ('public','unlisted')
        when 'local'  then m.scope_entity_id = any(coalesce(p_scope_ids, '{}'::uuid[]))
                           and private.tag_visible(m.scope, m.created_by, m.visibility,
                                                   m.scope_entity_kind, m.scope_entity_id)
        else m.created_by = auth.uid()
      end
    order by m.id, m.matched_via
  ) r
  order by (r.created_by = auth.uid()) desc nulls last, r.usage_count desc
  limit p_limit;
$$;

drop function public.get_entity_tags(uuid);

create function public.get_entity_tags(
  p_entity_id uuid
) returns table (
  tag_id          uuid,
  code            text,
  label           text,
  category        text,
  color           text,
  icon            text,
  scope           text,
  scope_entity_id uuid,
  added_by        uuid,
  added_at        timestamptz
) language sql stable security definer
set search_path = '' as $$
  select
    t.id, t.code, t.label, t.category, t.color, t.icon,
    t.scope, t.scope_entity_id,
    et.added_by, et.added_at
  from public.entity_tags et
  join public.tags t on t.id = et.tag_id
  where et.entity_id = p_entity_id
    and t.is_active
    and private.tag_visible(t.scope, t.created_by, t.visibility,
                            t.scope_entity_kind, t.scope_entity_id)
  order by et.added_at;
$$;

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
) language sql stable security definer
set search_path = '' as $$
  with src as (
    select s.id from public.tags s
    where s.id = p_tag_id
      and private.tag_visible(s.scope, s.created_by, s.visibility,
                              s.scope_entity_kind, s.scope_entity_id)
  )
  select * from (
    select
      t.id, t.code, t.label, t.category, t.color,
      tr.relationship,
      0::bigint as co_occurrences
    from src
    join public.tag_relationships tr
      on tr.from_tag_id = src.id or tr.to_tag_id = src.id
    join public.tags t on t.id = case
      when tr.from_tag_id = src.id then tr.to_tag_id
      else tr.from_tag_id
    end
    where t.is_active
      and private.tag_visible(t.scope, t.created_by, t.visibility,
                              t.scope_entity_kind, t.scope_entity_id)

    union all

    select
      t.id, t.code, t.label, t.category, t.color,
      'co-occurs' as relationship,
      count(*) as co_occurrences
    from src
    join public.entity_tags et1 on et1.tag_id = src.id
    join public.entity_tags et2 on et2.entity_id = et1.entity_id
      and et2.tag_id != src.id
    join public.tags t on t.id = et2.tag_id
    where t.is_active
      and private.tag_visible(t.scope, t.created_by, t.visibility,
                              t.scope_entity_kind, t.scope_entity_id)
    group by t.id, t.code, t.label, t.category, t.color
  ) r
  order by co_occurrences desc, relationship
  limit p_limit;
$$;

grant execute on function public.search_tags(text, text, int, uuid[]) to anon, authenticated;
grant execute on function public.get_entity_tags(uuid) to authenticated;


-- ============================================================
-- SEARCH INDEX: only publicly-scoped tags are indexed
-- ============================================================
create or replace function private.sync_tag_search()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if TG_OP = 'DELETE' then
    delete from public.search_index where entity_id = old.id;
    return old;
  end if;

  if not new.is_active or new.scope not in ('global','personal') then
    delete from public.search_index where entity_id = new.id;
    return new;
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
      and t.is_active
      and t.scope in ('global','personal')
  )
  where entity_id = v_entity_id;
  return coalesce(new, old);
end;
$$;
