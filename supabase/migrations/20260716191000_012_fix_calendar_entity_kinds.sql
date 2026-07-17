-- Ensure calendar-backed entity triggers insert valid entity kinds.
insert into public.entity_kinds (code, label) values
  ('calendar', 'Calendar'),
  ('calendar_event', 'Calendar Event')
on conflict (code) do nothing;
