-- ============================================================
-- DOCUMENT ITEM TYPE REGISTRY
-- Controls what item types exist, how they render, and what
-- schema their content jsonb must conform to.
-- New types = insert a row, no schema migration needed.
-- ============================================================
create table public.document_item_types (
  code           text primary key,
  label          text not null,
  description    text,
  icon           text,
  category       text not null check (category in (
    'content',     -- text, rich text, headings
    'media',       -- images, video, audio, files
    'embed',       -- links, iframes, code
    'data',        -- tables, charts, polls, forms
    'reference',   -- citations, entity links, glossary
    'layout',      -- dividers, spacers, columns
    'interactive', -- polls, votes, ratings, quizzes
    'time'         -- events, reminders, countdowns
  )),
  -- json schema hint for the content field (informational)
  content_schema jsonb,
  is_active      bool not null default true,
  requires_feature text references public.feature_flags(name),
                            -- null = always available
  created_at     timestamptz not null default now()
);

insert into public.document_item_types
  (code, label, icon, category, content_schema) values

-- ── content ──────────────────────────────────────────────────
('text',
 'Text',         '📝', 'content',
 '{"text": "string"}'),

('heading',
 'Heading',      '🔤', 'content',
 '{"text": "string", "level": "1|2|3"}'),

('callout',
 'Callout',      '💬', 'content',
 '{"text": "string", "kind": "info|warning|tip|danger"}'),

('quote',
 'Quote',        '❝',  'content',
 '{"text": "string", "attribution": "string?"}'),

('divider',
 'Divider',      '─',  'layout',
 '{}'),

-- ── media ────────────────────────────────────────────────────
('image',
 'Image',        '🖼',  'media',
 '{"url": "string", "caption": "string?", "alt": "string?"}'),

('video',
 'Video',        '🎬', 'media',
 '{"url": "string", "caption": "string?"}'),

('audio',
 'Audio',        '🎵', 'media',
 '{"url": "string", "caption": "string?"}'),

('file',
 'File',         '📎', 'media',
 '{"url": "string", "filename": "string", "size_bytes": "number?"}'),

-- ── embed ────────────────────────────────────────────────────
('link',
 'Link',         '🔗', 'embed',
 '{"url": "string", "label": "string?", "description": "string?", "image_url": "string?"}'),

('code',
 'Code Block',   '💻', 'embed',
 '{"code": "string", "language": "string?"}'),

('embed',
 'Embed',        '🌐', 'embed',
 '{"url": "string", "title": "string?"}'),

-- ── data ─────────────────────────────────────────────────────
('table',
 'Table',        '📊', 'data',
 '{"headers": "string[]", "rows": "string[][]"}'),

('chart',
 'Chart',        '📈', 'data',
 '{"kind": "bar|line|pie", "data": "object", "title": "string?"}'),

('checklist',
 'Checklist',    '✅', 'data',
 '{"items": "[{text, checked}]"}'),

-- ── interactive ───────────────────────────────────────────────
('poll',
 'Poll',         '🗳',  'interactive',
 '{"question": "string", "options": "string[]", "allow_multiple": "bool?"}'),

('rating',
 'Rating',       '⭐', 'interactive',
 '{"question": "string", "max": "number", "current": "number?"}'),

('vote',
 'Vote',         '👍', 'interactive',
 '{"question": "string", "options": "[{label, votes}]"}'),

('survey_section',
 'Survey Section','📋','interactive',
 '{"title": "string", "description": "string?"}'),

-- ── reference ────────────────────────────────────────────────
('reference',
 'Entity Reference','🔖','reference',
 '{"entity_id": "uuid", "entity_kind": "string", "title": "string?"}'),

('citation',
 'Citation',     '📚', 'reference',
 '{"source": "string", "url": "string?", "note": "string?"}'),

('glossary_term',
 'Glossary Term','📖', 'reference',
 '{"term": "string", "definition": "string"}'),

-- ── time ─────────────────────────────────────────────────────
('calendar',
 'Calendar Widget','📅','time',
 '{"calendar_id": "uuid?"}'),

('calendar_item',
 'Event',        '🗓',  'time',
 '{"title": "string", "starts_at": "datetime", "ends_at": "datetime?", "location": "string?"}'),

('countdown',
 'Countdown',    '⏳', 'time',
 '{"target_date": "datetime", "label": "string?"}'),

('recurring_marker',
 'Recurring',    '🔁', 'time',
 '{"rrule": "string", "label": "string?", "next_occurrence": "datetime?"}');


-- ============================================================
-- UPDATE documents.document_items check constraint
-- Replaces the hardcoded type list with a FK to the registry
-- ============================================================
alter table public.document_items
  drop constraint if exists document_items_type_check;

alter table public.document_items
  add constraint document_items_type_fk
  foreign key (type) references public.document_item_types(code);


-- ============================================================
-- GRANTS
-- ============================================================
grant select on public.document_item_types to anon, authenticated;