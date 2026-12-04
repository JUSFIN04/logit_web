insert into public.document_item_types
  (code, label, description, category, content_schema)
values
  ('timeline', 'Timeline', 'Manually entered timeline events', 'time',
   '{"title":"string","events":"[{date, title, description}]"}'),
  ('contract', 'Contract draft', 'Draft terms and unverified names; not signatures', 'data',
   '{"title":"string","parties":"string","terms":"string","signers":"string[]"}')
on conflict (code) do nothing;
