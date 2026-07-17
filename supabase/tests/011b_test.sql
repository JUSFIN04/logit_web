-- supabase/tests/011b_test.sql
begin;
select plan(16);

select has_table('public', 'calendars',
  'calendars table exists');
select has_table('public', 'calendar_events',
  'calendar_events table exists');
select has_table('public', 'reminders',
  'reminders table exists');

select has_column('public', 'calendars', 'color',
  'calendars has color');
select has_column('public', 'calendars', 'deleted_at',
  'calendars has soft delete');
select has_column('public', 'calendar_events', 'rrule',
  'calendar_events has rrule');
select has_column('public', 'calendar_events', 'is_all_day',
  'calendar_events has is_all_day');
select has_column('public', 'reminders', 'escalation_count',
  'reminders has escalation_count');

select has_trigger('public', 'calendars',
  'trg_entity_insert_calendar',
  'entity trigger on calendars exists');
select has_trigger('public', 'calendar_events',
  'trg_entity_insert_calendar_event',
  'entity trigger on calendar_events exists');
select has_trigger('public', 'calendars',
  'trg_sync_calendar_search',
  'calendar search trigger exists');
select has_trigger('public', 'reminders',
  'trg_schedule_reminder',
  'reminder schedule trigger exists');

select has_index('public', 'calendar_events',
  'idx_calendar_events_range',
  'date range index exists');
select has_index('public', 'reminders',
  'idx_reminders_due',
  'reminders due index exists');

-- has_access now handles calendars correctly
select results_eq(
  $$select private.has_access(
      'calendars',
      '00000000-0000-0000-0000-000000000000'::uuid,
      'viewer'::acl_role
    )$$,
  array[false],
  'has_access handles calendars without error'
);

-- calendar_events handled correctly too
select results_eq(
  $$select private.has_access(
      'calendar_events',
      '00000000-0000-0000-0000-000000000000'::uuid,
      'viewer'::acl_role
    )$$,
  array[false],
  'has_access handles calendar_events without error'
);

select * from finish();
rollback;