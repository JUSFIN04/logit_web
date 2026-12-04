import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import AppNavbar from '@/components/navigation/AppNavbar'
import TagSearch, { type SelectedTag } from '@/components/tags/TagSearch'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function TagSearchPage({
  searchParams,
}: {
  searchParams: Promise<{ tags?: string; match?: string; children?: string; q?: string }>
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  const sp = await searchParams
  const ids = (sp.tags ?? '').split(',').filter(id => UUID.test(id)).slice(0, 10)

  const { data: tags } = ids.length
    ? await supabase
        .from('tags')
        .select('id, code, label, category, color, scope')
        .in('id', ids)
    : { data: [] }

  return (
    <div className="min-h-screen bg-gray-50">
      <AppNavbar active="tags" />
      <main className="max-w-4xl mx-auto p-6">
        <TagSearch
          initialTags={(tags ?? []) as SelectedTag[]}
          initialMatch={sp.match === 'any' ? 'any' : 'all'}
          initialChildren={sp.children !== '0'}
          initialQuery={sp.q ?? ''}
        />
      </main>
    </div>
  )
}
