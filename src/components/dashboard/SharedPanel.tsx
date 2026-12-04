import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

type SharedItem = {
  entity_table: string
  entity_id: string
  title: string
  role: string
  principal_type: string
  principal_id: string
  expires_at: string | null
}

function entityHref(table: string, id: string) {
  switch (table) {
    case 'documents': return `/documents/${id}`
    case 'folders': return `/dashboard?tab=posts&folder=${id}`
    case 'calendars': return `/calendar/${id}`
    case 'tags': return `/tags/${id}`
    default: return '/dashboard?tab=shared'
  }
}

export default async function SharedPanel() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  const { data, error } = await supabase.rpc('get_shared_with_me')
  const items = (data ?? []) as SharedItem[]

  return (
    <section className="space-y-4">
        <header>
          <h1 className="text-2xl font-semibold text-gray-900">Shared with me</h1>
          <p className="mt-1 text-sm text-gray-500">Items shared directly with you or with one of your groups.</p>
        </header>
        {error && <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error.message}</p>}
        {!error && items.length === 0 && (
          <div className="rounded-xl border bg-white p-8 text-center text-sm text-gray-500">
            Nothing has been shared with you yet.
          </div>
        )}
        <ul className="divide-y rounded-xl border bg-white">
          {items.map(item => (
            <li key={`${item.entity_table}:${item.entity_id}:${item.principal_type}:${item.principal_id}`}>
              <Link href={entityHref(item.entity_table, item.entity_id)} className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-gray-50">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-gray-900">{item.title}</span>
                  <span className="mt-0.5 block text-xs text-gray-500">
                    {item.entity_table.replace(/s$/, '')} · {item.role}
                    {item.principal_type === 'group' ? ' · through a group' : ''}
                    {item.expires_at ? ` · expires ${new Date(item.expires_at).toLocaleDateString()}` : ''}
                  </span>
                </span>
                <span className="text-sm text-gray-400">→</span>
              </Link>
            </li>
          ))}
        </ul>
    </section>
  )
}
