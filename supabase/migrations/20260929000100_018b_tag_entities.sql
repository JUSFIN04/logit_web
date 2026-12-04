-- Tags were meant to be entities (016) but never registered, so the
-- search_index FK rejected every tag created after the seed.

insert into public.entity_kinds (code, label) values ('tag', 'Tag')
on conflict (code) do nothing;

create or replace function private.entity_insert_tag()
returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if new.id is null then
    new.id := gen_random_uuid();
  end if;
  insert into public.entities (id, kind)
  values (new.id, 'tag')
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger trg_entity_insert_tag
  before insert on public.tags
  for each row execute function private.entity_insert_tag();

insert into public.entities (id, kind)
select id, 'tag' from public.tags
on conflict (id) do nothing;

-- backfill search index for existing public tags
update public.tags set updated_at = now()
where scope in ('global','personal') and is_active;
