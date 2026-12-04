-- Invoice document item type + media-capable table cells.
-- Registry-only change; document_items.content is already jsonb.

insert into public.document_item_types
  (code, label, icon, category, content_schema) values
('invoice',
 'Invoice',      '🧾', 'data',
 '{"number": "string", "status": "draft|sent|paid|overdue|void", "issued_at": "date", "due_at": "date?", "from": "string", "bill_to": "string", "currency": "string", "tax_rate": "number", "line_items": "[{description, quantity, unit_price}]", "notes": "string?"}')
on conflict (code) do nothing;

update public.document_item_types
set content_schema =
  '{"headers": "string[]", "rows": "(string | {type: text|image|video|audio|link|file, text?, url?, label?})[][]"}'
where code = 'table';
