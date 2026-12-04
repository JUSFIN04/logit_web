-- ============================================================
-- TEMPLATES TABLE
-- Extends the existing entities system.
-- A template is a document marked as forkable.
-- ============================================================
create table public.templates (
  id              uuid primary key
    references public.entities(id) on delete cascade,
  title           text not null,
  description     text,
  category        text not null check (category in (
    'review',        -- TV, movies, books, products
    'reference',     -- recipes, instructions, how-tos
    'standard',      -- ISO-style, procedures, specs
    'survey',        -- polls, feedback forms
    'journal',       -- recurring logs, diaries
    'planning',      -- projects, goals, agendas
    'custom'
  )),
  -- the template document that gets copied on fork
  document_id     uuid not null references public.documents(id),
  owner_id        uuid not null references public.profiles(id),
  is_platform     bool not null default false,
                            -- platform templates visible to all
  visibility      visibility_level not null default 'public',
  fork_count      int not null default 0,
  -- lineage (simplified version of full DAG from the design)
  forked_from_id  uuid references public.templates(id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create trigger trg_templates_updated_at
  before update on public.templates
  for each row execute function private.set_updated_at();

create index idx_templates_category
  on public.templates (category, visibility);
create index idx_templates_owner
  on public.templates (owner_id);

create or replace function private.entity_insert_template()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if new.id is null then
    new.id := gen_random_uuid();
  end if;
  insert into public.entities (id, kind)
  values (new.id, 'template')
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger trg_entity_insert_template
  before insert on public.templates
  for each row execute function private.entity_insert_template();

alter table public.templates enable row level security;

create policy templates_select on public.templates
  for select using (
    visibility in ('public','unlisted')
    or owner_id = auth.uid()
  );
create policy templates_insert on public.templates
  for insert with check (owner_id = auth.uid());
create policy templates_update on public.templates
  for update using (owner_id = auth.uid());
create policy templates_delete on public.templates
  for delete using (owner_id = auth.uid());


-- ============================================================
-- FORK TEMPLATE
-- Creates a new document pre-populated from the template.
-- ============================================================
create or replace function public.fork_template(
  p_template_id uuid,
  p_title       text  default null,
  p_folder_id   uuid  default null
) returns uuid language plpgsql security definer
set search_path = '' as $$
declare
  v_tmpl      public.templates;
  v_src_doc   public.documents;
  v_new_doc_id uuid := gen_random_uuid();
  v_folder_id  uuid;
  v_item       record;
begin
  select * into v_tmpl
  from public.templates where id = p_template_id;

  if v_tmpl is null then
    raise exception 'Template not found';
  end if;

  select * into v_src_doc
  from public.documents where id = v_tmpl.document_id;

  -- resolve target folder
  v_folder_id := coalesce(p_folder_id, (
    select id from public.folders
    where owner_id = auth.uid()
      and name     = 'My Documents'
      and deleted_at is null
    limit 1
  ));

  -- create the entity row first
  insert into public.entities (id, kind)
  values (v_new_doc_id, 'document');

  -- create the new document
  insert into public.documents (
    id, title, description, folder_id, owner_id, visibility
  ) values (
    v_new_doc_id,
    coalesce(p_title, v_tmpl.title),
    v_src_doc.description,
    v_folder_id,
    auth.uid(),
    'private'
  );

  -- copy all document items from the template document
  for v_item in
    select * from public.document_items
    where document_id = v_tmpl.document_id
      and deleted_at  is null
    order by order_key, created_at
  loop
    declare v_new_item_id uuid := gen_random_uuid();
    begin
      insert into public.entities (id, kind)
      values (v_new_item_id, 'document_item');

      insert into public.document_items (
        id, document_id, section_id, type,
        content, order_key, owner_id
      ) values (
        v_new_item_id,
        v_new_doc_id,
        null,              -- sections not copied for simplicity
        v_item.type,
        v_item.content,
        v_item.order_key,
        auth.uid()
      );
    end;
  end loop;

  -- bump fork count on template
  update public.templates
  set fork_count = fork_count + 1
  where id = p_template_id;

  return v_new_doc_id;
end;
$$;


-- ============================================================
-- SEED PLATFORM TEMPLATES
-- Each template needs a document + items, then a template row.
-- ============================================================
do $$
declare
  -- TV/Movie review
  v_doc_id    uuid := gen_random_uuid();
  v_tmpl_id   uuid := gen_random_uuid();
  v_item_id   uuid;

  -- Recipe / Instructions
  v_doc2_id   uuid := gen_random_uuid();
  v_tmpl2_id  uuid := gen_random_uuid();

  -- Standard / Procedure
  v_doc3_id   uuid := gen_random_uuid();
  v_tmpl3_id  uuid := gen_random_uuid();

  -- Survey
  v_doc4_id   uuid := gen_random_uuid();
  v_tmpl4_id  uuid := gen_random_uuid();

  -- Meeting / Recurring
  v_doc5_id   uuid := gen_random_uuid();
  v_tmpl5_id  uuid := gen_random_uuid();

begin

  -- ── TV / Movie Review ──────────────────────────────────────
  insert into public.entities (id, kind) values (v_doc_id, 'document');
  insert into public.documents (id, title, owner_id, visibility)
  values (v_doc_id, 'TV / Movie Review', '00000000-0000-0000-0000-000000000000', 'private');

  -- heading
  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc_id, 'heading',
    '{"text": "Title", "level": "1"}', 'a', '00000000-0000-0000-0000-000000000000');

  -- metadata table
  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc_id, 'table',
    '{"headers": ["Field","Value"], "rows": [["Genre",""], ["Year",""], ["Director",""], ["Runtime",""], ["Platform",""]]}',
    'b', '00000000-0000-0000-0000-000000000000');

  -- rating
  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc_id, 'rating',
    '{"question": "Overall Rating", "max": 10, "current": 0}',
    'c', '00000000-0000-0000-0000-000000000000');

  -- sections
  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc_id, 'heading', '{"text": "What I Liked", "level": "2"}',
    'd', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc_id, 'text', '{"text": ""}',
    'e', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc_id, 'heading', '{"text": "What Did Not Work", "level": "2"}',
    'f', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc_id, 'text', '{"text": ""}',
    'g', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc_id, 'heading', '{"text": "Verdict", "level": "2"}',
    'h', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc_id, 'text', '{"text": ""}',
    'i', '00000000-0000-0000-0000-000000000000');

  -- template row
  insert into public.entities (id, kind) values (v_tmpl_id, 'template');
  insert into public.templates (id, title, description, category, document_id, owner_id, is_platform)
  values (v_tmpl_id, 'TV / Movie Review',
    'Rate and review a film or TV show with structured sections.',
    'review', v_doc_id, '00000000-0000-0000-0000-000000000000', true);


  -- ── Recipe / Instructions ─────────────────────────────────
  insert into public.entities (id, kind) values (v_doc2_id, 'document');
  insert into public.documents (id, title, owner_id, visibility)
  values (v_doc2_id, 'Recipe / Instructions', '00000000-0000-0000-0000-000000000000', 'private');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc2_id, 'heading', '{"text": "Recipe Name", "level": "1"}',
    'a', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc2_id, 'table',
    '{"headers": ["",""], "rows": [["Prep time",""], ["Cook time",""], ["Servings",""], ["Difficulty",""]]}',
    'b', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc2_id, 'heading', '{"text": "Ingredients", "level": "2"}',
    'c', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc2_id, 'checklist',
    '{"items": [{"text": "Ingredient 1", "checked": false}, {"text": "Ingredient 2", "checked": false}]}',
    'd', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc2_id, 'heading', '{"text": "Steps", "level": "2"}',
    'e', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc2_id, 'text', '{"text": "Step 1:\nStep 2:\nStep 3:"}',
    'f', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc2_id, 'heading', '{"text": "Notes", "level": "2"}',
    'g', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc2_id, 'text', '{"text": ""}',
    'h', '00000000-0000-0000-0000-000000000000');

  insert into public.entities (id, kind) values (v_tmpl2_id, 'template');
  insert into public.templates (id, title, description, category, document_id, owner_id, is_platform)
  values (v_tmpl2_id, 'Recipe / Instructions',
    'Document a recipe or step-by-step process with ingredients and checklist.',
    'reference', v_doc2_id, '00000000-0000-0000-0000-000000000000', true);


  -- ── Standard / Procedure ──────────────────────────────────
  insert into public.entities (id, kind) values (v_doc3_id, 'document');
  insert into public.documents (id, title, owner_id, visibility)
  values (v_doc3_id, 'Standard / Procedure', '00000000-0000-0000-0000-000000000000', 'private');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc3_id, 'heading', '{"text": "Standard Title", "level": "1"}',
    'a', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc3_id, 'table',
    '{"headers": ["Field","Value"], "rows": [["Version","1.0"], ["Status","Draft"], ["Owner",""], ["Effective Date",""], ["Review Date",""]]}',
    'b', '00000000-0000-0000-0000-000000000000');

  foreach v_item_id in array array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()]
  loop null; end loop;

  for v_item_id in
    select gen_random_uuid() loop end loop;

  declare
    v_headings text[] := array['Purpose','Scope','Definitions','Procedure','References'];
    v_keys     text[] := array['c','d','e','f','g','h','i','j','k'];
    i int := 0;
    h text;
  begin
    foreach h in array v_headings loop
      i := i + 1;
      declare v_h_id uuid := gen_random_uuid(); v_t_id uuid := gen_random_uuid();
      begin
        insert into public.entities (id, kind) values (v_h_id, 'document_item');
        insert into public.document_items (id, document_id, type, content, order_key, owner_id)
        values (v_h_id, v_doc3_id, 'heading',
          jsonb_build_object('text', h, 'level', '2'),
          v_keys[i*2-1], '00000000-0000-0000-0000-000000000000');

        insert into public.entities (id, kind) values (v_t_id, 'document_item');
        insert into public.document_items (id, document_id, type, content, order_key, owner_id)
        values (v_t_id, v_doc3_id, 'text',
          '{"text": ""}',
          v_keys[i*2], '00000000-0000-0000-0000-000000000000');
      end;
    end loop;
  end;

  insert into public.entities (id, kind) values (v_tmpl3_id, 'template');
  insert into public.templates (id, title, description, category, document_id, owner_id, is_platform)
  values (v_tmpl3_id, 'Standard / Procedure',
    'ISO-style document for defining standards, policies, and procedures.',
    'standard', v_doc3_id, '00000000-0000-0000-0000-000000000000', true);


  -- ── Survey ────────────────────────────────────────────────
  insert into public.entities (id, kind) values (v_doc4_id, 'document');
  insert into public.documents (id, title, owner_id, visibility)
  values (v_doc4_id, 'Survey / Feedback Form', '00000000-0000-0000-0000-000000000000', 'private');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc4_id, 'heading', '{"text": "Survey Title", "level": "1"}',
    'a', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc4_id, 'text', '{"text": "Please answer the following questions."}',
    'b', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc4_id, 'poll',
    '{"question": "Question 1", "options": ["Option A", "Option B", "Option C"], "allow_multiple": false}',
    'c', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc4_id, 'rating',
    '{"question": "How would you rate your experience?", "max": 5, "current": 0}',
    'd', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc4_id, 'text',
    '{"text": "Additional comments:"}',
    'e', '00000000-0000-0000-0000-000000000000');

  insert into public.entities (id, kind) values (v_tmpl4_id, 'template');
  insert into public.templates (id, title, description, category, document_id, owner_id, is_platform)
  values (v_tmpl4_id, 'Survey / Feedback Form',
    'Collect structured feedback with polls, ratings, and open responses.',
    'survey', v_doc4_id, '00000000-0000-0000-0000-000000000000', true);


  -- ── Meeting / Recurring Doc ────────────────────────────────
  insert into public.entities (id, kind) values (v_doc5_id, 'document');
  insert into public.documents (id, title, owner_id, visibility)
  values (v_doc5_id, 'Meeting Notes', '00000000-0000-0000-0000-000000000000', 'private');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc5_id, 'heading', '{"text": "Meeting Title", "level": "1"}',
    'a', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc5_id, 'table',
    '{"headers": ["",""], "rows": [["Date",""], ["Attendees",""], ["Facilitator",""]]}',
    'b', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc5_id, 'recurring_marker',
    '{"rrule": "FREQ=WEEKLY;BYDAY=MO", "label": "Weekly Monday meeting"}',
    'c', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc5_id, 'heading', '{"text": "Agenda", "level": "2"}',
    'd', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc5_id, 'checklist',
    '{"items": [{"text": "Agenda item 1", "checked": false}, {"text": "Agenda item 2", "checked": false}]}',
    'e', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc5_id, 'heading', '{"text": "Notes", "level": "2"}',
    'f', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc5_id, 'text', '{"text": ""}',
    'g', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc5_id, 'heading', '{"text": "Action Items", "level": "2"}',
    'h', '00000000-0000-0000-0000-000000000000');

  v_item_id := gen_random_uuid();
  insert into public.entities (id, kind) values (v_item_id, 'document_item');
  insert into public.document_items (id, document_id, type, content, order_key, owner_id)
  values (v_item_id, v_doc5_id, 'checklist',
    '{"items": [{"text": "Owner — Action", "checked": false}]}',
    'i', '00000000-0000-0000-0000-000000000000');

  insert into public.entities (id, kind) values (v_tmpl5_id, 'template');
  insert into public.templates (id, title, description, category, document_id, owner_id, is_platform)
  values (v_tmpl5_id, 'Meeting Notes',
    'Structured meeting notes with agenda, attendees, and action items. Supports recurring schedule.',
    'journal', v_doc5_id, '00000000-0000-0000-0000-000000000000', true);

end;
$$;

grant select on public.templates to anon, authenticated;
grant insert, update, delete on public.templates to authenticated;
grant execute on function public.fork_template(uuid, text, uuid) to authenticated;