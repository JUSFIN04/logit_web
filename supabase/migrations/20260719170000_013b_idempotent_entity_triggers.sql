-- Entity triggers must tolerate ids already registered by callers that
-- insert into public.entities first (014 seeds, fork_template, 015 recurring).

-- System owner for platform-seeded content (014 templates). No email/password: cannot sign in.
insert into auth.users (id, instance_id, aud, role, raw_user_meta_data, created_at, updated_at)
values (
  '00000000-0000-0000-0000-000000000000',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated',
  '{"username": "logit"}'::jsonb,
  now(), now()
)
on conflict (id) do nothing;

update public.profiles
set profile_type = 'service', display_name = 'Logit'
where id = '00000000-0000-0000-0000-000000000000';

create or replace function private.entity_insert_document()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if new.id is null then
    new.id := gen_random_uuid();
  end if;
  insert into public.entities (id, kind)
  values (new.id, 'document')
  on conflict (id) do nothing;
  return new;
end;
$$;

create or replace function private.entity_insert_document_item()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if new.id is null then
    new.id := gen_random_uuid();
  end if;
  insert into public.entities (id, kind)
  values (new.id, 'document_item')
  on conflict (id) do nothing;
  return new;
end;
$$;

create or replace function private.entity_insert_calendar_event()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if new.id is null then
    new.id := gen_random_uuid();
  end if;
  insert into public.entities (id, kind)
  values (new.id, 'calendar_event')
  on conflict (id) do nothing;
  return new;
end;
$$;
