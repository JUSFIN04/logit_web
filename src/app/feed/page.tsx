import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import FeedView from '@/components/feed/FeedView'
import AppNavbar from '@/components/navigation/AppNavbar'

export default async function FeedPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  // recent public + own documents
  const { data: documents } = await supabase
    .from('documents')
    .select(`
      id, title, description, visibility,
      created_at, updated_at, owner_id,
      profiles:owner_id (
        id, username, display_name, avatar_url
      ),
      folders (
        id, name
      )
    `)
    .is('deleted_at', null)
    .or(`visibility.in.(public,unlisted),owner_id.eq.${user.id}`)
    .order('updated_at', { ascending: false })
    .limit(30)

  // recent events for activity
  const { data: events } = await supabase
    .from('observable_events')
    .select(`
      id, event_kind, entity_kind, entity_id,
      actor_id, created_at, payload,
      profiles:actor_id (
        id, username, display_name, avatar_url
      )
    `)
    .in('event_kind', [
      'created','reaction_added','follow_added','comment_added'
    ])
    .order('created_at', { ascending: false })
    .limit(20)

  return (
    <div className="min-h-screen bg-gray-50">
      <AppNavbar active="feed" />

      <main className="max-w-5xl mx-auto p-6">
        <FeedView
          documents={(documents ?? []).map((doc) => ({
            ...doc,
            profiles: Array.isArray(doc.profiles)
              ? doc.profiles[0]
              : doc.profiles,
            folders: Array.isArray(doc.folders)
              ? doc.folders[0]
              : doc.folders,
          }))}
          events={(events ?? []).map((event) => ({
            ...event,
            profiles: Array.isArray(event.profiles)
              ? event.profiles[0]
              : event.profiles,
          }))}
          currentUserId={user.id}
        />
      </main>
    </div>
  )
}