-- ============================================================
-- DOCUMENTS: the core content container
-- Shareable entities — permissions inherit from parent folder
-- unless the document has its own permission rows
-- ============================================================
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  description text,
  folder_id uuid references public.folders(id) on delete set null,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  visibility visibility_level not null default 'private',
  order_key text,
  -- content freshness signal
  last_verified_at timestamptz,
  -- soft delete
  deleted_at timestamptz,
  deleted_by uuid references public.profiles(id),
  delete_reason text,
  -- audit
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_documents_updated_at
  before update on public.documents
  for each row execute function private.set_updated_at();

create index idx_documents_folder
  on public.documents (folder_id)
  where deleted_at is null;

create index idx_documents_owner
  on public.documents (owner_id)
  where deleted_at is null;

create index idx_documents_visibility
  on public.documents (visibility)
  where deleted_at is null;


-- ============================================================
-- ENTITY TRIGGER for documents
-- ============================================================
create or replace function private.entity_insert_document()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if new.id is null then
    insert into public.entities (id, kind)
    values (gen_random_uuid(), 'document')
    returning id into new.id;
  else
    insert into public.entities (id, kind)
    values (new.id, 'document');
  end if;
  return new;
end;
$$;

create trigger trg_entity_insert_document
  before insert on public.documents
  for each row execute function private.entity_insert_document();


-- ============================================================
-- SECTIONS: ordered groups within a document
-- Layout: stack (default), grid, or table
-- Not shareable — inherits permissions from parent document
-- ============================================================
create table public.sections (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  title text,
  layout text not null default 'stack'
    check (layout in ('stack','grid','table')),
  columns int check (columns >= 1),
  order_key text,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_sections_updated_at
  before update on public.sections
  for each row execute function private.set_updated_at();

create index idx_sections_document
  on public.sections (document_id);

create or replace function private.entity_insert_section()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if new.id is null then
    insert into public.entities (id, kind)
    values (gen_random_uuid(), 'section')
    returning id into new.id;
  else
    insert into public.entities (id, kind)
    values (new.id, 'section');
  end if;
  return new;
end;
$$;

create trigger trg_entity_insert_section
  before insert on public.sections
  for each row execute function private.entity_insert_section();


-- ============================================================
-- DOCUMENT ITEMS: the actual content inside sections
-- Types: text, link, media, poll, reference, calendar, calendar_item
-- Not shareable — inherits from parent document
-- ============================================================
create table public.document_items (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  section_id uuid references public.sections(id) on delete cascade,
  type text not null check (type in (
    'text','link','media','poll','reference','calendar','calendar_item'
  )),
  content jsonb,
  files text[],
  -- grid layout position (used when section layout = 'grid' or 'table')
  row_pos int,
  col_pos int,
  row_span int default 1,
  col_span int default 1,
  -- ordering within section
  order_key text,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  -- soft delete
  deleted_at timestamptz,
  deleted_by uuid references public.profiles(id),
  -- audit
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_document_items_updated_at
  before update on public.document_items
  for each row execute function private.set_updated_at();

create index idx_document_items_document
  on public.document_items (document_id)
  where deleted_at is null;

create index idx_document_items_section
  on public.document_items (section_id)
  where deleted_at is null;

create or replace function private.entity_insert_document_item()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if new.id is null then
    insert into public.entities (id, kind)
    values (gen_random_uuid(), 'document_item')
    returning id into new.id;
  else
    insert into public.entities (id, kind)
    values (new.id, 'document_item');
  end if;
  return new;
end;
$$;

create trigger trg_entity_insert_document_item
  before insert on public.document_items
  for each row execute function private.entity_insert_document_item();


-- ============================================================
-- ENTITY FILE ATTACHMENTS
-- Replaces files text[] for anything needing ordered metadata
-- files text[] on document_items handles simple cases
-- entity_files handles ordered, typed, metadata-rich attachments
-- ============================================================
create table public.entity_files (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities(id) on delete cascade,
  entity_kind text not null,
  storage_path text not null,
  mime_type text,
  size_bytes bigint,
  filename text,
  metadata jsonb,
  uploaded_by uuid references public.profiles(id),
  order_key text,
  created_at timestamptz not null default now()
);

create index idx_entity_files_entity
  on public.entity_files (entity_id, order_key);


-- ============================================================
-- ENTITY REVISIONS: lightweight editing history
-- Distinct from blockchain content_versions (attestation)
-- This is the "undo / restore previous version" layer
-- ============================================================
create table public.entity_revisions (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities(id) on delete cascade,
  entity_kind text not null,
  version int not null,
  -- structured diff from previous version
  diff jsonb not null,
  -- full snapshot of key fields at this version
  snapshot jsonb,
  changed_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create index idx_entity_revisions_entity
  on public.entity_revisions (entity_id, version desc);

-- trigger: auto-capture revision when document title or
-- visibility changes (expand to cover more fields as needed)
create or replace function private.capture_document_revision()
returns trigger language plpgsql security definer
set search_path = '' as $$
declare
  v_version int;
  v_diff jsonb := '{}';
begin
  -- only capture if meaningful fields changed
  if old.title = new.title
    and old.visibility = new.visibility
    and old.description is not distinct from new.description
  then
    return new;
  end if;

  -- get next version number
  select coalesce(max(version), 0) + 1
  into v_version
  from public.entity_revisions
  where entity_id = new.id;

  -- build diff
  if old.title != new.title then
    v_diff := v_diff || jsonb_build_object(
      'title', jsonb_build_object('from', old.title, 'to', new.title)
    );
  end if;

  if old.visibility != new.visibility then
    v_diff := v_diff || jsonb_build_object(
      'visibility', jsonb_build_object(
        'from', old.visibility, 'to', new.visibility
      )
    );
  end if;

  if old.description is distinct from new.description then
    v_diff := v_diff || jsonb_build_object(
      'description', jsonb_build_object(
        'from', old.description, 'to', new.description
      )
    );
  end if;

  insert into public.entity_revisions (
    entity_id, entity_kind, version, diff,
    snapshot, changed_by
  ) values (
    new.id, 'document', v_version, v_diff,
    jsonb_build_object(
      'title', new.title,
      'visibility', new.visibility,
      'description', new.description
    ),
    auth.uid()
  );

  return new;
end;
$$;

create trigger trg_capture_document_revision
  after update on public.documents
  for each row execute function private.capture_document_revision();


-- ============================================================
-- TEMPORARY RLS (replaced by full ACL in migration 005)
-- ============================================================
alter table public.documents enable row level security;
alter table public.sections enable row level security;
alter table public.document_items enable row level security;
alter table public.entity_files enable row level security;
alter table public.entity_revisions enable row level security;

-- documents: owner sees all, others see public/unlisted
create policy documents_select_simple on public.documents
  for select using (
    owner_id = auth.uid()
    or visibility in ('public','unlisted')
  );
create policy documents_insert on public.documents
  for insert with check (owner_id = auth.uid());
create policy documents_update_simple on public.documents
  for update using (owner_id = auth.uid());
create policy documents_delete on public.documents
  for delete using (owner_id = auth.uid());

-- sections: follow parent document owner
create policy sections_select on public.sections
  for select using (owner_id = auth.uid());
create policy sections_insert on public.sections
  for insert with check (owner_id = auth.uid());
create policy sections_update on public.sections
  for update using (owner_id = auth.uid());
create policy sections_delete on public.sections
  for delete using (owner_id = auth.uid());

-- document items: follow parent document owner
create policy items_select on public.document_items
  for select using (owner_id = auth.uid());
create policy items_insert on public.document_items
  for insert with check (owner_id = auth.uid());
create policy items_update on public.document_items
  for update using (owner_id = auth.uid());
create policy items_delete on public.document_items
  for delete using (owner_id = auth.uid());

-- entity files: owner of the entity
create policy entity_files_select on public.entity_files
  for select using (uploaded_by = auth.uid());
create policy entity_files_insert on public.entity_files
  for insert with check (uploaded_by = auth.uid());
create policy entity_files_delete on public.entity_files
  for delete using (uploaded_by = auth.uid());

-- revisions: visible to document owner
create policy revisions_select on public.entity_revisions
  for select using (changed_by = auth.uid());


-- ============================================================
-- GRANTS
-- ============================================================
grant usage on schema public to anon, authenticated;

grant select on public.documents to anon, authenticated;
grant insert, update, delete on public.documents to authenticated;

grant select on public.sections to anon, authenticated;
grant insert, update, delete on public.sections to authenticated;

grant select on public.document_items to anon, authenticated;
grant insert, update, delete on public.document_items to authenticated;

grant select on public.entity_files to anon, authenticated;
grant insert, update, delete on public.entity_files to authenticated;

grant select on public.entity_revisions to anon, authenticated;
grant insert on public.entity_revisions to authenticated;