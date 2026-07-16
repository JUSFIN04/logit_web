import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'

export default async function MessagesPage() {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  const { data: memberships } = await supabase
    .from('conversation_members')
    .select(`
      conversation_id,
      last_read_at,
      conversations (
        id, kind, title, updated_at,
        conversation_members (
          profile_id,
          profiles (
            id, username, display_name, avatar_url
          )
        )
      )
    `)
    .eq('profile_id', user.id)
    .is('left_at', null)
    .order('joined_at', { ascending: false })

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white border-b px-6 py-4
                      flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Link
            href="/dashboard"
            className="text-gray-400 hover:text-gray-600
                       text-sm transition-colors"
          >
            ← Dashboard
          </Link>
          <h1 className="text-lg font-semibold text-gray-900">
            Messages
          </h1>
        </div>
      </nav>

      <main className="max-w-2xl mx-auto p-6">
        {!memberships || memberships.length === 0 ? (
          <div className="bg-white border rounded-lg p-12 text-center">
            <div className="text-4xl mb-3">💬</div>
            <p className="text-gray-500 text-sm">
              No conversations yet.
            </p>
            <p className="text-gray-400 text-xs mt-1">
              Visit someone&apos;s profile to start a conversation.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {memberships.map(m => {
              const conv = m.conversations as unknown as {
                id: string
                kind: string
                title: string | null
                updated_at: string
                conversation_members: Array<{
                  profile_id: string
                  profiles: {
                    id: string
                    username: string
                    display_name: string | null
                    avatar_url: string | null
                  }
                }>
              }

              if (!conv) return null

              // for direct conversations, show the other person
              const otherMember = conv.conversation_members
                ?.find(cm => cm.profile_id !== user.id)

              const displayName = conv.kind === 'direct'
                ? (otherMember?.profiles?.display_name
                   || otherMember?.profiles?.username
                   || 'Unknown')
                : (conv.title || 'Group conversation')

              return (
                <Link
                  key={m.conversation_id}
                  href={`/messages/${m.conversation_id}`}
                  className="bg-white border rounded-lg px-4 py-3
                             flex items-center gap-3
                             hover:border-blue-300 transition-colors"
                >
                  <div className="w-10 h-10 rounded-full bg-blue-100
                                  flex items-center justify-center
                                  text-sm font-bold text-blue-600
                                  shrink-0">
                    {displayName[0]?.toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900
                                  truncate">
                      {displayName}
                    </p>
                    <p className="text-xs text-gray-400">
                      {new Date(conv.updated_at).toLocaleDateString()}
                    </p>
                  </div>
                </Link>
              )
            })}
          </div>
        )}
      </main>
    </div>
  )
}