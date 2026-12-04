import { createClient } from '@/lib/supabase/server'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import TagBadge from '@/components/tags/TagBadge'
import { contextFeedHref } from '@/lib/discussions'
import PublicEntityView from '@/components/public/PublicEntityView'
import type { Metadata } from 'next'

export const metadata: Metadata = { robots: { index: false, follow: false } }

export default async function TagPage({
  params,
}: {
  params: Promise<{ code: string }>
}) {
  const { code } = await params
  const supabase = await createClient()

  // accepts a tag id (any scope) or a global tag code
  const isId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(code)
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    const result = isId ? { data: code, error: null } : await supabase.rpc('get_public_tag_id', { p_code: code })
    if (result.error) throw new Error(`Unable to load public tag: ${result.error.message}`)
    if (!result.data) notFound()
    return <PublicEntityView table="tags" id={result.data} />
  }
  const { data: tag } = isId
    ? await supabase.from('tags').select('*').eq('id', code).maybeSingle()
    : await supabase
        .from('tags')
        .select('*')
        .eq('code', code)
        .eq('scope', 'global')
        .eq('is_active', true)
        .maybeSingle()

  if (!tag) notFound()

  // entities tagged with this tag (entity_tags has no FK to documents, so no embed)
  const { data: usage } = await supabase
    .rpc('get_tag_usage', { p_tag_id: tag.id, p_limit: 30 })
  const entityTags = (usage ?? []) as {
    entity_id:   string
    entity_kind: string
    title:       string
    link_id:     string
    link_kind:   string
    added_at:    string
  }[]

  // related tags
  const { data: related } = await supabase
    .rpc('get_related_tags', {
      p_tag_id: tag.id,
      p_limit:  12,
    })

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white border-b px-6 py-4 flex items-center gap-4">
        <Link href="/tags"
              className="text-gray-400 hover:text-gray-600 text-sm transition-colors">
          ← Tags
        </Link>
      </nav>

      <main className="max-w-4xl mx-auto p-6">
        <div className="mb-6">
          <div className="flex items-center gap-3 mb-2">
            <TagBadge tag={tag} size="md" />
            <span className="text-sm text-gray-400">
              {tag.usage_count} uses
            </span>
            <Link href={`/tags/search?tags=${tag.id}`}
                  className="ml-auto text-sm text-blue-600 hover:underline">
              Search with this tag →
            </Link>
          </div>
          {tag.description && (
            <p className="text-gray-600">{tag.description}</p>
          )}
          <Link href={contextFeedHref('tags', tag.id)} className="inline-block mt-3 text-blue-700 text-sm">Open tag posts and discussions</Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* tagged entities */}
          <div className="lg:col-span-2 space-y-3">
            <h2 className="text-sm font-semibold text-gray-500 uppercase
                           tracking-wide">
              Tagged content
            </h2>

            {entityTags.length === 0 ? (
              <div className="bg-white border rounded-xl p-8 text-center">
                <p className="text-gray-400 text-sm">Nothing tagged yet.</p>
              </div>
            ) : (
              entityTags.map(et => {
                const inner = (
                  <>
                    <p className="text-sm font-medium text-gray-900">
                      {et.title}
                    </p>
                    <p className="text-xs text-gray-400 mt-1">
                      {et.entity_kind.replace('_', ' ')}
                      {' · '}
                      {new Date(et.added_at).toLocaleDateString()}
                    </p>
                  </>
                )

                return et.link_kind === 'document' ? (
                  <Link
                    key={et.entity_id}
                    href={`/documents/${et.link_id}`}
                    className="block bg-white border rounded-xl p-4
                               hover:border-blue-300 transition-colors"
                  >
                    {inner}
                  </Link>
                ) : (
                  <div key={et.entity_id} className="bg-white border rounded-xl p-4">
                    {inner}
                  </div>
                )
              })
            )}
          </div>

          {/* related tags */}
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-gray-500 uppercase
                           tracking-wide">
              Related tags
            </h2>

            {related && related.length > 0 ? (
              <div className="bg-white border rounded-xl p-4 flex flex-wrap gap-2">
                {related.map((r: {
                  id: string
                  code: string
                  label: string
                  category: string
                  color: string | null
                  relationship: string
                }) => (
                  <Link key={r.id} href={`/tags/${r.id}`}>
                    <TagBadge tag={r} size="xs" />
                  </Link>
                ))}
              </div>
            ) : (
              <div className="bg-white border rounded-xl p-4">
                <p className="text-xs text-gray-400">No related tags yet.</p>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  )
}