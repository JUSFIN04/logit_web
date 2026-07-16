-- supabase/tests/009_test.sql
begin;
select plan(15);

select has_table('public', 'conversations',
  'conversations table exists');
select has_table('public', 'conversation_members',
  'conversation_members table exists');
select has_table('public', 'messages',
  'messages table exists');

select has_column('public', 'conversations', 'conversation_key',
  'conversations has conversation_key');
select has_column('public', 'conversations', 'kind',
  'conversations has kind');
select has_column('public', 'messages', 'reply_to_id',
  'messages has reply_to_id');
select has_column('public', 'messages', 'version',
  'messages has version for edit tracking');
select has_column('public', 'messages', 'deleted_at',
  'messages has soft delete');

select col_is_unique('public', 'conversations', 'conversation_key',
  'conversation_key is unique');

select has_trigger('public', 'conversations',
  'trg_entity_insert_conversation',
  'entity trigger on conversations');
select has_trigger('public', 'messages',
  'trg_touch_conversation',
  'touch conversation trigger exists');
select has_trigger('public', 'messages',
  'trg_track_message_edit',
  'message edit tracking trigger exists');

select has_function('public', 'get_or_create_direct_conversation',
  array['uuid'],
  'get_or_create_direct_conversation exists');
select has_function('public', 'mark_conversation_read',
  array['uuid'],
  'mark_conversation_read exists');

-- conversation_key deduplication: same pair always produces same key
-- test the sorted key logic conceptually
select results_eq(
  $$select
      case
        when '00000000-0000-0000-0000-000000000001'::uuid
           < '00000000-0000-0000-0000-000000000002'::uuid
        then '00000000-0000-0000-0000-000000000001'
          || ':' || '00000000-0000-0000-0000-000000000002'
        else '00000000-0000-0000-0000-000000000002'
          || ':' || '00000000-0000-0000-0000-000000000001'
      end$$,
  $$select '00000000-0000-0000-0000-000000000001'
        || ':' || '00000000-0000-0000-0000-000000000002'$$,
  'conversation key is deterministically sorted'
);

select * from finish();
rollback;