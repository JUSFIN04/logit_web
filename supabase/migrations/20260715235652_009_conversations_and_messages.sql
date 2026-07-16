-- ============================================================
-- CONVERSATIONS
-- Messages are NOT entities — high volume, no need for the
-- full entity infrastructure. Conversations ARE entities
-- so they can be followed and referenced.
-- ============================================================
create table public.conversations (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null default 'direct'
    check (kind in ('direct','group')),
  -- for direct conversations: a stable deduplicated key
  -- computed as the sorted pair of participant IDs
  -- prevents duplicate DM threads between the same two users
  conversation_key text unique,
  -- for group conversations: optional title
  title        text,
  group_id     uuid references public.groups(id) on delete cascade,
  created_by   uuid not null references public.profiles(id) on delete cascade,
  -- soft delete
  deleted_at   timestamptz,
  deleted_by   uuid references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create trigger trg_conversations_updated_at
  before update on public.conversations
  for each row execute function private.set_updated_at();

create index idx_conversations_key
  on public.conversations (conversation_key)
  where conversation_key is not null;
create index idx_conversations_group
  on public.conversations (group_id)
  where group_id is not null;


-- ============================================================
-- ENTITY TRIGGER for conversations
-- ============================================================
create or replace function private.entity_insert_conversation()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if new.id is null then
    insert into public.entities (id, kind)
    values (gen_random_uuid(), 'conversation')
    returning id into new.id;
  else
    insert into public.entities (id, kind)
    values (new.id, 'conversation');
  end if;
  return new;
end;
$$;

create trigger trg_entity_insert_conversation
  before insert on public.conversations
  for each row execute function private.entity_insert_conversation();


-- ============================================================
-- CONVERSATION MEMBERS
-- Tracks who is in each conversation and when they last read it
-- ============================================================
create table public.conversation_members (
  conversation_id uuid not null
    references public.conversations(id) on delete cascade,
  profile_id      uuid not null
    references public.profiles(id) on delete cascade,
  -- when this member last read the conversation
  last_read_at    timestamptz,
  -- soft-left: member left but history is preserved
  left_at         timestamptz,
  joined_at       timestamptz not null default now(),
  primary key (conversation_id, profile_id)
);

create index idx_conv_members_profile
  on public.conversation_members (profile_id)
  where left_at is null;
create index idx_conv_members_unread
  on public.conversation_members (profile_id, last_read_at)
  where left_at is null;


-- ============================================================
-- MESSAGES
-- NOT entities. Append-only in practice.
-- Soft delete: sets deleted_at, content replaced with null.
-- ============================================================
create table public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null
    references public.conversations(id) on delete cascade,
  sender_id       uuid not null
    references public.profiles(id) on delete cascade,
  content         text,
  -- for replies: which message this is replying to
  reply_to_id     uuid references public.messages(id) on delete set null,
  -- attachments handled via entity_files referencing this message id
  -- (messages are not entities, so entity_files uses a nullable approach)
  -- soft delete
  deleted_at      timestamptz,
  deleted_by      uuid references public.profiles(id),
  -- edit history: bump version on every content change
  version         int not null default 1,
  edited_at       timestamptz,
  created_at      timestamptz not null default now()
);

create index idx_messages_conversation
  on public.messages (conversation_id, created_at)
  where deleted_at is null;
create index idx_messages_sender
  on public.messages (sender_id)
  where deleted_at is null;
create index idx_messages_reply
  on public.messages (reply_to_id)
  where reply_to_id is not null;


-- ============================================================
-- SECURITY DEFINER HELPERS (same pattern as group helpers)
-- Avoids RLS recursion on conversation_members policies
-- ============================================================
create or replace function private.is_conversation_member(
  p_conversation_id uuid
) returns bool language sql security definer
set search_path = ''
set row_security = off as $$
  select exists (
    select 1 from public.conversation_members
    where conversation_id = p_conversation_id
      and profile_id      = auth.uid()
      and left_at         is null
  );
$$;


-- ============================================================
-- RLS
-- ============================================================
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;

-- conversations: visible to members only
create policy conversations_select on public.conversations
  for select using (
    deleted_at is null
    and private.is_conversation_member(id)
  );

create policy conversations_insert on public.conversations
  for insert with check (created_by = auth.uid());

create policy conversations_update on public.conversations
  for update using (
    created_by = auth.uid()
    and deleted_at is null
  );

create policy conversations_delete on public.conversations
  for delete using (created_by = auth.uid());

-- conversation members: members see the member list
create policy conv_members_select on public.conversation_members
  for select using (
    private.is_conversation_member(conversation_id)
  );

create policy conv_members_insert on public.conversation_members
  for insert with check (
    -- adding yourself (joining or being added by creator)
    profile_id = auth.uid()
    -- or the conversation creator is adding someone
    or exists (
      select 1 from public.conversations c
      where c.id         = conversation_id
        and c.created_by = auth.uid()
    )
  );

create policy conv_members_update on public.conversation_members
  for update using (
    -- only update your own membership (e.g. last_read_at)
    profile_id = auth.uid()
  );

create policy conv_members_delete on public.conversation_members
  for delete using (
    -- leave yourself
    profile_id = auth.uid()
    -- or conversation creator removes someone
    or exists (
      select 1 from public.conversations c
      where c.id         = conversation_id
        and c.created_by = auth.uid()
    )
  );

-- messages: members of the conversation can read
create policy messages_select on public.messages
  for select using (
    deleted_at is null
    and private.is_conversation_member(conversation_id)
  );

create policy messages_insert on public.messages
  for insert with check (
    sender_id = auth.uid()
    and private.is_conversation_member(conversation_id)
  );

-- only sender can edit their own message
create policy messages_update on public.messages
  for update using (
    sender_id  = auth.uid()
    and deleted_at is null
  );

-- soft delete: sender or conversation creator
create policy messages_delete on public.messages
  for delete using (
    sender_id = auth.uid()
    or exists (
      select 1 from public.conversations c
      where c.id         = conversation_id
        and c.created_by = auth.uid()
    )
  );


-- ============================================================
-- UPDATE updated_at ON conversations WHEN A MESSAGE IS SENT
-- Enables sorting conversations by most recent activity
-- ============================================================
create or replace function private.touch_conversation_on_message()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  update public.conversations
  set updated_at = now()
  where id = new.conversation_id;
  return new;
end;
$$;

create trigger trg_touch_conversation
  after insert on public.messages
  for each row execute function private.touch_conversation_on_message();


-- ============================================================
-- TRACK MESSAGE EDITS
-- Increment version and set edited_at on content change
-- ============================================================
create or replace function private.track_message_edit()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if new.content is distinct from old.content then
    new.version   := old.version + 1;
    new.edited_at := now();
  end if;
  return new;
end;
$$;

create trigger trg_track_message_edit
  before update on public.messages
  for each row execute function private.track_message_edit();


-- ============================================================
-- HELPER: get or create a direct conversation between two users
-- Returns existing conversation_id or creates a new one.
-- conversation_key is sorted so (A,B) and (B,A) are the same.
-- ============================================================
create or replace function public.get_or_create_direct_conversation(
  p_other_profile_id uuid
) returns uuid language plpgsql security definer
set search_path = '' as $$
declare
  v_uid  uuid := auth.uid();
  v_key  text;
  v_id   uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  if p_other_profile_id = v_uid then
    raise exception 'Cannot start a conversation with yourself';
  end if;

  -- stable key: always smaller UUID first
  v_key := case
    when v_uid < p_other_profile_id
      then v_uid::text || ':' || p_other_profile_id::text
      else p_other_profile_id::text || ':' || v_uid::text
  end;

  -- return existing if found
  select id into v_id
  from public.conversations
  where conversation_key = v_key
    and deleted_at is null;

  if v_id is not null then
    return v_id;
  end if;

  -- create new direct conversation
  insert into public.conversations (
    kind, conversation_key, created_by
  )
  values ('direct', v_key, v_uid)
  returning id into v_id;

  -- add both participants
  insert into public.conversation_members (conversation_id, profile_id)
  values (v_id, v_uid), (v_id, p_other_profile_id);

  return v_id;
end;
$$;


-- ============================================================
-- HELPER: mark conversation as read for current user
-- ============================================================
create or replace function public.mark_conversation_read(
  p_conversation_id uuid
) returns void language sql security definer
set search_path = '' as $$
  update public.conversation_members
  set last_read_at = now()
  where conversation_id = p_conversation_id
    and profile_id      = auth.uid();
$$;


-- ============================================================
-- VIEW: unread message counts per conversation for current user
-- ============================================================
create or replace view public.conversation_unread_counts as
select
  cm.profile_id,
  cm.conversation_id,
  count(m.id) as unread_count
from public.conversation_members cm
left join public.messages m
  on  m.conversation_id = cm.conversation_id
  and m.created_at      > coalesce(cm.last_read_at, '1970-01-01')
  and m.sender_id      != cm.profile_id
  and m.deleted_at     is null
where cm.left_at is null
group by cm.profile_id, cm.conversation_id;


-- ============================================================
-- GRANTS
-- ============================================================
grant usage on schema public to anon, authenticated;

grant select on public.conversations        to authenticated;
grant insert, update, delete
  on public.conversations                   to authenticated;

grant select on public.conversation_members to authenticated;
grant insert, update, delete
  on public.conversation_members            to authenticated;

grant select on public.messages             to authenticated;
grant insert, update, delete
  on public.messages                        to authenticated;

grant select on public.conversation_unread_counts to authenticated;

grant execute on function
  public.get_or_create_direct_conversation(uuid) to authenticated;
grant execute on function
  public.mark_conversation_read(uuid)             to authenticated;