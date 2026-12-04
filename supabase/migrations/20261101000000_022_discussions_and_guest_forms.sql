-- Publishing uses one audience context, never a union of unrelated ACLs.
create table public.discussion_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('thread', 'blog')),
  title text not null check (length(trim(title)) between 1 and 200),
  body text not null check (length(trim(body)) between 1 and 30000),
  visibility text not null default 'public' check (visibility in ('public', 'private')),
  context_table text check (context_table in ('documents', 'folders', 'groups', 'tags', 'calendars')),
  context_id uuid references public.entities(id) on delete cascade,
  document_id uuid references public.documents(id) on delete set null,
  is_locked boolean not null default false,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((context_table is null) = (context_id is null))
);
create index discussion_posts_feed_idx on public.discussion_posts (created_at desc, id desc)
  where deleted_at is null;
create index discussion_posts_context_idx on public.discussion_posts (context_table, context_id, created_at desc)
  where deleted_at is null;
create index discussion_posts_author_idx on public.discussion_posts (author_id, created_at desc);
create trigger trg_discussion_posts_updated_at before update on public.discussion_posts
  for each row execute function private.set_updated_at();

create table public.discussion_replies (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.discussion_posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  parent_id uuid references public.discussion_replies(id),
  body text not null check (length(trim(body)) between 1 and 10000),
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
create index discussion_replies_post_idx on public.discussion_replies (post_id, created_at, id);
create index discussion_replies_author_idx on public.discussion_replies (author_id, created_at desc);

create or replace function private.discussion_context_access(p_table text, p_id uuid, p_mode text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then return false; end if;
  if p_table is null then return p_id is null; end if;
  if p_table = 'groups' then
    return exists (
      select 1 from public.groups g where g.id = p_id and g.deleted_at is null
        and (
          g.owner_id = v_uid
          or (p_mode = 'read' and g.visibility in ('public', 'unlisted'))
          or exists (
            select 1 from public.group_members m
            where m.group_id = g.id and m.profile_id = v_uid
              and (p_mode in ('read', 'write') or m.role in ('owner', 'admin'))
          )
        )
    );
  end if;
  if p_table not in ('documents', 'folders', 'tags', 'calendars') then return false; end if;
  if not private.has_access(p_table, p_id, 'viewer') then return false; end if;
  case p_mode
    when 'read' then return true;
    when 'write' then return private.can_interact(p_table, p_id, v_uid);
    when 'moderate' then return private.can_moderate(p_table, p_id, v_uid);
    else return false;
  end case;
end;
$$;

create or replace function private.can_read_discussion(p_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.discussion_posts p
    where p.id = p_id and p.deleted_at is null and auth.uid() is not null
      and private.discussion_context_access(p.context_table, p.context_id, 'read')
      and (p.context_id is not null or p.visibility = 'public' or p.author_id = auth.uid())
  );
$$;
alter table public.discussion_posts enable row level security;
alter table public.discussion_replies enable row level security;
revoke all on public.discussion_posts, public.discussion_replies from anon, authenticated;
grant select on public.discussion_posts, public.discussion_replies to authenticated;
create policy discussion_posts_select on public.discussion_posts for select to authenticated
  using (private.can_read_discussion(id));
create policy discussion_replies_select on public.discussion_replies for select to authenticated
  using (private.can_read_discussion(post_id));

create or replace function public.create_discussion(
  p_kind text, p_title text, p_body text, p_visibility text default 'public',
  p_context_table text default null, p_context_id uuid default null,
  p_document_id uuid default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null or not private.discussion_context_access(p_context_table, p_context_id, 'write') then
    raise exception 'You do not have permission to publish in this context' using errcode = '42501';
  end if;
  if p_document_id is not null and not private.has_access('documents', p_document_id, 'viewer') then
    raise exception 'You do not have permission to insert this document' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 22));
  if (select count(*) from public.discussion_posts
      where author_id = auth.uid() and created_at > now() - interval '1 minute') >= 10 then
    raise exception 'Publishing too quickly. Try again in a minute' using errcode = 'P0001';
  end if;
  insert into public.discussion_posts (author_id, kind, title, body, visibility, context_table, context_id, document_id)
  values (auth.uid(), p_kind, trim(p_title), trim(p_body), p_visibility, p_context_table, p_context_id, p_document_id)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.update_discussion(p_id uuid, p_action text, p_title text default null, p_body text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_post public.discussion_posts;
begin
  select * into v_post from public.discussion_posts where id = p_id for update;
  if not private.can_read_discussion(p_id) or not (
    v_post.author_id = auth.uid()
    or (v_post.context_id is not null and private.discussion_context_access(v_post.context_table, v_post.context_id, 'moderate'))
  ) then raise exception 'You do not have permission to manage this post' using errcode = '42501'; end if;
  case p_action
    when 'edit' then
      if v_post.author_id <> auth.uid() then raise exception 'Only the author can edit this post' using errcode = '42501'; end if;
      update public.discussion_posts set title = trim(p_title), body = trim(p_body) where id = p_id;
    when 'lock' then update public.discussion_posts set is_locked = true where id = p_id;
    when 'unlock' then update public.discussion_posts set is_locked = false where id = p_id;
    when 'delete' then update public.discussion_posts set deleted_at = now() where id = p_id;
    else raise exception 'Invalid post action';
  end case;
end;
$$;

create or replace function public.reply_to_discussion(p_post_id uuid, p_body text, p_parent_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_post public.discussion_posts;
  v_parent public.discussion_replies;
  v_id uuid;
begin
  select * into v_post from public.discussion_posts where id = p_post_id for update;
  if not private.can_read_discussion(p_post_id)
    or not private.discussion_context_access(v_post.context_table, v_post.context_id, 'write') then
    raise exception 'You do not have permission to reply' using errcode = '42501';
  end if;
  if v_post.is_locked then raise exception 'This discussion is locked'; end if;
  if p_parent_id is not null then
    select * into v_parent from public.discussion_replies
      where id = p_parent_id and post_id = p_post_id and deleted_at is null;
    if not found then raise exception 'Reply target is not available in this discussion'; end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 22));
  if (select count(*) from public.discussion_replies
      where author_id = auth.uid() and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Replying too quickly. Try again in a minute';
  end if;
  insert into public.discussion_replies (post_id, author_id, parent_id, body)
  values (p_post_id, auth.uid(), p_parent_id, trim(p_body)) returning id into v_id;
  -- At most two transactional alerts; subscriber fan-out remains worker-owned.
  insert into public.notifications (profile_id, kind, title, link_url, group_key)
  select recipient, 'discussion_reply', 'A discussion you participated in has a new reply',
    '/threads/' || p_post_id::text, 'discussion:' || p_post_id::text
  from (select v_post.author_id as recipient union select v_parent.author_id) recipients
  where recipient is not null and recipient <> auth.uid()
    and coalesce((select in_app_enabled from public.notification_preferences where profile_id = recipient), true);
  return v_id;
end;
$$;

create or replace function public.delete_discussion_reply(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_reply public.discussion_replies; v_post public.discussion_posts;
begin
  select * into v_reply from public.discussion_replies where id = p_id;
  select * into v_post from public.discussion_posts where id = v_reply.post_id;
  if not private.can_read_discussion(v_reply.post_id) or not (
    v_reply.author_id = auth.uid() or v_post.author_id = auth.uid()
    or (v_post.context_id is not null and private.discussion_context_access(v_post.context_table, v_post.context_id, 'moderate'))
  ) then raise exception 'You do not have permission to remove this reply' using errcode = '42501'; end if;
  update public.discussion_replies set body = '[Removed]', deleted_at = now() where id = p_id;
end;
$$;

create or replace function public.get_discussion_feed(
  p_mode text default 'home', p_context_table text default null, p_context_id uuid default null,
  p_page integer default 0
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare v_result jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to view feeds' using errcode = '42501'; end if;
  if p_mode not in ('home', 'following', 'groups', 'tags', 'folders', 'entities')
    or p_page is null or p_page < 0 or p_page > 1000
    or ((p_context_table is null) <> (p_context_id is null)) then raise exception 'Invalid feed filter'; end if;
  select coalesce(jsonb_agg(row_data order by created_at desc, id desc), '[]'::jsonb) into v_result
  from (
    select p.id, p.created_at, jsonb_build_object(
      'id', p.id, 'kind', p.kind, 'title', p.title, 'body', left(p.body, 500),
      'author_id', p.author_id, 'created_at', p.created_at, 'is_locked', p.is_locked,
      'context_table', p.context_table, 'context_id', p.context_id,
      'author', (select coalesce(display_name, username) from public.profiles where id = p.author_id),
      'reply_count', (select count(*) from public.discussion_replies r where r.post_id = p.id and r.deleted_at is null)
    ) as row_data
    from public.discussion_posts p
    where (p_context_table is null or (p.context_table = p_context_table and p.context_id = p_context_id))
      and case p_mode
        when 'following' then exists (select 1 from public.follows f where f.profile_id = auth.uid()
          and f.entity_id in (p.context_id, p.author_id, p.document_id))
        when 'groups' then p.context_table = 'groups'
          and exists (select 1 from public.group_members m where m.group_id = p.context_id and m.profile_id = auth.uid())
        when 'tags' then p.context_table = 'tags'
        when 'folders' then p.context_table = 'folders'
        when 'entities' then p.context_id is not null
        else true
      end
    order by p.created_at desc, p.id desc limit 21 offset p_page * 20
  ) rows;
  return v_result;
end;
$$;

create or replace function public.get_discussion_permissions(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_post public.discussion_posts;
begin
  if not private.can_read_discussion(p_id) then raise exception 'Post is unavailable' using errcode = '42501'; end if;
  select * into v_post from public.discussion_posts where id = p_id;
  return jsonb_build_object(
    'can_reply', not v_post.is_locked and private.discussion_context_access(v_post.context_table, v_post.context_id, 'write'),
    'can_manage', v_post.author_id = auth.uid()
      or (v_post.context_id is not null and private.discussion_context_access(v_post.context_table, v_post.context_id, 'moderate'))
  );
end;
$$;

-- Guest form URLs and receipts are bearer capabilities; raw tokens are never stored.
create table public.guest_forms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 200),
  description text not null default '' check (length(description) <= 3000),
  fields jsonb not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  is_open boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.guest_form_codes (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.guest_forms(id) on delete cascade,
  kind text not null check (kind in ('individual', 'shared')),
  label text not null check (length(trim(label)) between 1 and 200),
  code_hash text not null,
  max_uses integer not null check (max_uses between 1 and 1000),
  uses integer not null default 0,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check (kind <> 'individual' or max_uses = 1)
);
create index guest_form_codes_form_idx on public.guest_form_codes (form_id);
create table public.guest_form_attempts (
  form_id uuid primary key references public.guest_forms(id) on delete cascade,
  attempts integer not null default 0,
  window_started_at timestamptz not null default now()
);
create table public.guest_form_submissions (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.guest_forms(id) on delete cascade,
  code_id uuid not null references public.guest_form_codes(id),
  display_name text not null check (length(trim(display_name)) between 1 and 200),
  answers jsonb not null,
  verification_method text not null check (verification_method in ('invitation_code', 'shared_code')),
  receipt_hash text not null unique check (receipt_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'received' check (status in ('received', 'reviewed')),
  host_response text not null default '' check (length(host_response) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index guest_form_submissions_form_idx on public.guest_form_submissions (form_id, created_at desc);
create trigger trg_guest_form_submissions_updated_at before update on public.guest_form_submissions
  for each row execute function private.set_updated_at();
alter table public.guest_forms enable row level security;
alter table public.guest_form_codes enable row level security;
alter table public.guest_form_attempts enable row level security;
alter table public.guest_form_submissions enable row level security;
revoke all on public.guest_forms, public.guest_form_codes, public.guest_form_attempts,
  public.guest_form_submissions from anon, authenticated;
grant select (id, owner_id, title, description, fields, is_open, created_at)
  on public.guest_forms to authenticated;
grant select (id, form_id, kind, label, max_uses, uses, expires_at, revoked_at, created_at)
  on public.guest_form_codes to authenticated;
grant select (id, form_id, code_id, display_name, answers, verification_method, status, host_response, created_at, updated_at)
  on public.guest_form_submissions to authenticated;
create policy guest_forms_owner on public.guest_forms for select to authenticated using (owner_id = auth.uid());
create policy guest_codes_owner on public.guest_form_codes for select to authenticated using (
  exists (select 1 from public.guest_forms f where f.id = form_id and f.owner_id = auth.uid())
);
create policy guest_submissions_owner on public.guest_form_submissions for select to authenticated using (
  exists (select 1 from public.guest_forms f where f.id = form_id and f.owner_id = auth.uid())
);

create or replace function private.valid_guest_fields(p_fields jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare v_field jsonb; v_keys text[] := '{}';
begin
  if p_fields is null or jsonb_typeof(p_fields) <> 'array' then return false; end if;
  if jsonb_array_length(p_fields) not between 1 and 20 then return false; end if;
  for v_field in select value from jsonb_array_elements(p_fields) loop
    if jsonb_typeof(v_field) <> 'object'
      or coalesce(v_field->>'key', '') !~ '^[a-z][a-z0-9_]{0,39}$'
      or jsonb_typeof(v_field->'label') is distinct from 'string'
      or length(trim(v_field->>'label')) not between 1 and 200
      or coalesce(v_field->>'type', '') not in ('text', 'textarea')
      or jsonb_typeof(v_field->'required') is distinct from 'boolean'
      or (v_field->>'key') = any(v_keys) then return false; end if;
    v_keys := array_append(v_keys, v_field->>'key');
  end loop;
  return true;
end;
$$;
alter table public.guest_forms add check (private.valid_guest_fields(fields));

create or replace function public.create_guest_form(p_title text, p_description text, p_fields jsonb, p_token_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to create forms' using errcode = '42501'; end if;
  if not private.valid_guest_fields(p_fields) then raise exception 'Invalid form fields'; end if;
  insert into public.guest_forms (owner_id, title, description, fields, token_hash)
  values (auth.uid(), trim(p_title), p_description, p_fields, p_token_hash) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.create_guest_form_code(
  p_form_id uuid, p_kind text, p_label text, p_code text, p_max_uses integer, p_expires_at timestamptz
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_code public.guest_form_codes;
begin
  perform 1 from public.guest_forms where id = p_form_id and owner_id = auth.uid() for update;
  if not found then raise exception 'You do not have permission to manage this form' using errcode = '42501'; end if;
  if p_code is null or p_code !~ '^[!-~]{8,64}$' then raise exception 'Codes must contain 8-64 printable ASCII characters without spaces'; end if;
  if p_expires_at is null or p_expires_at <= now() then raise exception 'Code expiry must be in the future'; end if;
  if (select count(*) from public.guest_form_codes where form_id = p_form_id and revoked_at is null and expires_at > now()) >= 100 then
    raise exception 'Revoke an existing code before adding another (100 active codes maximum)';
  end if;
  for v_code in select * from public.guest_form_codes
    where form_id = p_form_id and revoked_at is null and expires_at > now() loop
    if private.verify_share_access_code(p_code, v_code.code_hash) then raise exception 'That code is already active on this form'; end if;
  end loop;
  insert into public.guest_form_codes (form_id, kind, label, code_hash, max_uses, expires_at)
  values (p_form_id, p_kind, trim(p_label), private.hash_share_access_code(p_code), p_max_uses, p_expires_at)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.manage_guest_form(
  p_form_id uuid, p_action text, p_id uuid default null, p_response text default ''
) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.guest_forms where id = p_form_id and owner_id = auth.uid() for update;
  if not found then raise exception 'You do not have permission to manage this form' using errcode = '42501'; end if;
  case p_action
    when 'close' then update public.guest_forms set is_open = false where id = p_form_id;
    when 'open' then update public.guest_forms set is_open = true where id = p_form_id;
    when 'revoke' then
      update public.guest_form_codes set revoked_at = now() where id = p_id and form_id = p_form_id;
      if not found then raise exception 'Code not found'; end if;
    when 'review' then
      update public.guest_form_submissions set status = 'reviewed', host_response = p_response where id = p_id and form_id = p_form_id;
      if not found then raise exception 'Submission not found'; end if;
    else raise exception 'Invalid form action';
  end case;
end;
$$;

create or replace function public.resolve_guest_form(p_token_hash text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('title', title, 'description', description, 'fields', fields, 'is_open', is_open)
  from public.guest_forms where token_hash = p_token_hash;
$$;

create or replace function public.submit_guest_form(
  p_token_hash text, p_code text, p_display_name text, p_answers jsonb, p_receipt_hash text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_form public.guest_forms; v_code public.guest_form_codes; v_match public.guest_form_codes;
  v_attempt public.guest_form_attempts; v_field jsonb; v_keys text[] := '{}'; v_id uuid;
begin
  select * into v_form from public.guest_forms where token_hash = p_token_hash for update;
  if not found or not v_form.is_open then return jsonb_build_object('error', 'Form is unavailable or closed', 'status', 404); end if;
  insert into public.guest_form_attempts (form_id) values (v_form.id) on conflict do nothing;
  select * into v_attempt from public.guest_form_attempts where form_id = v_form.id for update;
  if v_attempt.window_started_at <= now() - interval '10 minutes' then
    update public.guest_form_attempts set attempts = 0, window_started_at = now() where form_id = v_form.id;
    v_attempt.attempts := 0;
  end if;
  if v_attempt.attempts >= 8 then return jsonb_build_object('error', 'Too many failed codes. Try again in 10 minutes', 'status', 429); end if;
  if p_code is not null and p_code ~ '^[!-~]{8,64}$' then
    for v_code in select * from public.guest_form_codes
      where form_id = v_form.id and revoked_at is null and expires_at > now() and uses < max_uses loop
      if private.verify_share_access_code(p_code, v_code.code_hash) then v_match := v_code; exit; end if;
    end loop;
  end if;
  if v_match.id is null then
    -- Return instead of raising so failed-attempt accounting commits.
    update public.guest_form_attempts set attempts = attempts + 1 where form_id = v_form.id;
    return jsonb_build_object('error', 'Invalid, expired, revoked, or exhausted code', 'status', 403);
  end if;
  if p_display_name is null or length(trim(p_display_name)) not between 1 and 200
    or p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    return jsonb_build_object('error', 'Invalid name or answers', 'status', 400);
  end if;
  for v_field in select value from jsonb_array_elements(v_form.fields) loop
    v_keys := array_append(v_keys, v_field->>'key');
    if (p_answers ? (v_field->>'key') and (
      jsonb_typeof(p_answers->(v_field->>'key')) <> 'string' or length(p_answers->>(v_field->>'key')) > 5000
    )) or ((v_field->>'required')::boolean and length(trim(coalesce(p_answers->>(v_field->>'key'), ''))) = 0) then
      return jsonb_build_object('error', 'Missing or invalid form answer', 'status', 400);
    end if;
  end loop;
  if exists (select 1 from jsonb_object_keys(p_answers) k where not k = any(v_keys)) then
    return jsonb_build_object('error', 'Unknown form field', 'status', 400);
  end if;
  insert into public.guest_form_submissions (form_id, code_id, display_name, answers, verification_method, receipt_hash)
  values (v_form.id, v_match.id, trim(p_display_name), p_answers,
    case v_match.kind when 'individual' then 'invitation_code' else 'shared_code' end, p_receipt_hash)
  returning id into v_id;
  update public.guest_form_codes set uses = uses + 1 where id = v_match.id;
  insert into public.notifications (profile_id, kind, title, link_url)
  select v_form.owner_id, 'guest_submission', 'A guest form received a submission', '/forms?form=' || v_form.id::text
  where coalesce((select in_app_enabled from public.notification_preferences where profile_id = v_form.owner_id), true);
  return jsonb_build_object('id', v_id);
end;
$$;

create or replace function public.get_guest_receipt(p_receipt_hash text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'title', f.title, 'display_name', s.display_name, 'status', s.status,
    'verification_method', s.verification_method, 'host_response', s.host_response,
    'created_at', s.created_at, 'updated_at', s.updated_at
  ) from public.guest_form_submissions s join public.guest_forms f on f.id = s.form_id
  where s.receipt_hash = p_receipt_hash;
$$;

revoke all on function private.discussion_context_access(text, uuid, text),
  private.can_read_discussion(uuid), private.valid_guest_fields(jsonb) from public;
grant execute on function private.discussion_context_access(text, uuid, text),
  private.can_read_discussion(uuid) to authenticated;
revoke all on function public.create_discussion(text,text,text,text,text,uuid,uuid),
  public.update_discussion(uuid,text,text,text), public.reply_to_discussion(uuid,text,uuid),
  public.delete_discussion_reply(uuid), public.get_discussion_feed(text,text,uuid,integer),
  public.get_discussion_permissions(uuid), public.create_guest_form(text,text,jsonb,text),
  public.create_guest_form_code(uuid,text,text,text,integer,timestamptz),
  public.manage_guest_form(uuid,text,uuid,text),
  public.resolve_guest_form(text), public.submit_guest_form(text,text,text,jsonb,text),
  public.get_guest_receipt(text) from public, anon, authenticated;
grant execute on function public.create_discussion(text,text,text,text,text,uuid,uuid),
  public.update_discussion(uuid,text,text,text), public.reply_to_discussion(uuid,text,uuid),
  public.delete_discussion_reply(uuid), public.get_discussion_feed(text,text,uuid,integer),
  public.get_discussion_permissions(uuid), public.create_guest_form(text,text,jsonb,text),
  public.create_guest_form_code(uuid,text,text,text,integer,timestamptz),
  public.manage_guest_form(uuid,text,uuid,text) to authenticated;
grant execute on function public.resolve_guest_form(text), public.submit_guest_form(text,text,text,jsonb,text),
  public.get_guest_receipt(text) to anon, authenticated;
