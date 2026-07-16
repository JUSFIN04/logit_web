import { createClient } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import MessageThread from '@/components/messages/MessageThread'

export default async function ConversationPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  // verify membership
  const { data: membership } = await supabase
    .from('conversation_members')
    .select('conversation_id')
    .eq('conversation_id', id)
    .eq('profile_id', user.id)
    .is('left_at', null)
    .single()

  if (!membership) notFound()

  const { data: messages } = await supabase
    .from('messages')
    .select(`
      *,
      profiles:sender_id (
        id, username, display_name, avatar_url
      )
    `)
    .eq('conversation_id', id)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
    .limit(50)

  // mark as read
  await supabase.rpc('mark_conversation_read', {
    p_conversation_id: id,
  })

  // get other participants for the header
  const { data: members } = await supabase
    .from('conversation_members')
    .select(`
      profile_id,
      profiles (
        id, username, display_name, avatar_url
      )
    `)
    .eq('conversation_id', id)
    .is('left_at', null)
    .neq('profile_id', user.id)

  const otherPerson = (members?.[0]?.profiles?.[0] ?? null) as {
    username: string
    display_name: string | null
  } | null

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <nav className="bg-white border-b px-6 py-4
                      flex items-center gap-4 shrink-0">
        <Link
          href="/messages"
          className="text-gray-400 hover:text-gray-600
                     text-sm transition-colors"
        >
          ← Messages
        </Link>
        <span className="text-gray-300">/</span>
        <h1 className="text-sm font-medium text-gray-900">
          {otherPerson?.display_name || otherPerson?.username || 'Conversation'}
        </h1>
      </nav>

      <MessageThread
        conversationId={id}
        currentUserId={user.id}
        initialMessages={messages ?? []}
      />
    </div>
  )
}