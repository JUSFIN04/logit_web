import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import AppNavbar from '@/components/navigation/AppNavbar'

export default async function GroupsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  const { data: groups } = await supabase
    .from('groups')
    .select('id, name, slug, description, visibility, join_policy, created_at')
    .is('deleted_at', null)
    .order('created_at', { ascending: false })

  return (
    <div className="min-h-screen bg-gray-50">
      <AppNavbar />

      <main className="max-w-4xl mx-auto p-6 space-y-4">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Groups</h1>
          <p className="text-sm text-gray-500 mt-1">
            Browse and open your groups.
          </p>
        </div>

        {(groups ?? []).length === 0 ? (
          <div className="bg-white border rounded-xl p-8 text-center">
            <p className="text-sm text-gray-500">No groups yet.</p>
            <Link href="/dashboard" className="text-sm text-blue-600 hover:underline mt-2 inline-block">
              Create one from Dashboard
            </Link>
          </div>
        ) : (
          <div className="space-y-2">
            {(groups ?? []).map((group) => (
              <Link
                key={group.id}
                href={`/groups/${group.slug}`}
                className="block bg-white border rounded-lg px-4 py-3 hover:border-blue-300 transition-colors"
              >
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-gray-900">{group.name}</p>
                    <p className="text-xs text-gray-500 mt-0.5">@{group.slug}</p>
                    {group.description && (
                      <p className="text-xs text-gray-500 mt-1 line-clamp-2">{group.description}</p>
                    )}
                  </div>
                  <p className="text-xs text-gray-400 shrink-0">
                    {group.visibility} · {group.join_policy}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  )
}
