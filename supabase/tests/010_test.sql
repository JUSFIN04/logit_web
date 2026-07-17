-- supabase/tests/010_test.sql
begin;
select plan(18);

select has_table('public', 'observable_events',
  'observable_events exists');
select has_table('public', 'subscriptions',
  'subscriptions exists');
select has_table('public', 'notification_preferences',
  'notification_preferences exists');
select has_table('public', 'notifications',
  'notifications exists');

-- schema versioning columns
select has_column('public', 'observable_events', 'schema_version',
  'events has schema_version');
select has_column('public', 'observable_events', 'producer',
  'events has producer');
select has_column('public', 'observable_events', 'payload',
  'events has payload');

-- notifications columns
select has_column('public', 'notifications', 'group_key',
  'notifications has group_key');
select has_column('public', 'notifications', 'is_read',
  'notifications has is_read');
select has_column('public', 'notifications', 'priority',
  'notifications has priority');

-- triggers
select has_trigger('public', 'observable_events',
  'trg_dispatch_notification_job',
  'dispatch trigger exists');
select has_trigger('public', 'messages',
  'trg_emit_message_event',
  'message event trigger exists');
select has_trigger('public', 'documents',
  'trg_emit_document_event',
  'document event trigger exists');
select has_trigger('public', 'profiles',
  'trg_create_notification_preferences',
  'notification preferences auto-create trigger exists');

-- indexes
select has_index('public', 'notifications',
  'idx_notifications_profile_unread',
  'unread notifications index exists');
select has_index('public', 'observable_events',
  'idx_events_kind',
  'events kind index exists');

-- functions
select has_function('public', 'emit_event',
  array['text','uuid','text','uuid','jsonb'],
  'emit_event function exists');
select has_function('public', 'get_unread_notification_count',
  'get_unread_notification_count exists');

select * from finish();
rollback;