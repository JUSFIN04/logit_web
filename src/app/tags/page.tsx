import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import TagCloud from '@/components/tags/TagCloud'

export default async function TagsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  const [{ data: tags }, { data: categories }] = await Promise.all([
    supabase
      .from('tags')
      .select('id, code, label, category, color, usage_count')
      .eq('is_active', true)
      .eq('scope', 'global')
      .in('visibility', ['public','unlisted'])
      .order('usage_count', { ascending: false })
      .limit(200),
    supabase
      .from('tag_categories')
      .select('code, label, icon, color')
      .eq('is_active', true)
      .order('code'),
  ])

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white border-b px-6 py-4 flex items-center gap-4">
        <Link href="/feed"
              className="text-gray-400 hover:text-gray-600 text-sm transition-colors">
          ← Feed
        </Link>
        <h1 className="text-lg font-semibold text-gray-900">Tags</h1>
        <span className="text-sm text-gray-400">
          {tags?.length ?? 0} tags
        </span>
        <Link href="/tags/studio"
              className="ml-auto text-sm text-blue-600 hover:underline">
          Tag Studio →
        </Link>
      </nav>
      <main className="max-w-4xl mx-auto p-6">
        <TagCloud
          tags={tags ?? []}
          categories={categories ?? []}
        />
      </main>
    </div>
  )
}