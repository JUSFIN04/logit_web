import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { ContextTable, DiscussionCard, FeedMode, contextFeedHref } from '@/lib/discussions'
import { getFeedContext, getFeedContexts, getRelatedFeedContexts } from '@/lib/feed-contexts'
import AppNavbar from '@/components/navigation/AppNavbar'
import FeedSidebar from '@/components/feed/FeedSidebar'
import PostComposer from '@/components/feed/PostComposer'
import DocumentFeed from '@/components/feed/DocumentFeed'
import FollowButton from '@/components/engagement/FollowButton'
import DatabaseUpgradeNotice, { isMissingPublishingSchema } from '@/components/feed/DatabaseUpgradeNotice'

const Filters = z.object({
  mode: FeedMode.default('home'), context_table: ContextTable.optional(), context_id: z.string().uuid().optional(),
  page: z.coerce.number().int().min(0).max(1000).default(0),
}).refine(value => Boolean(value.context_table) === Boolean(value.context_id))

export default async function FeedPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const parsed = Filters.safeParse(await searchParams)
  if (!parsed.success) notFound()
  const filters = parsed.data
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) redirect('/sign-in')
  const { data, error } = await db.rpc('get_discussion_feed', {
    p_mode: filters.mode === 'documents' ? 'home' : filters.mode,
    p_context_table: filters.context_table ?? null, p_context_id: filters.context_id ?? null, p_page: filters.page,
  })
  if (error) {
    console.error('Unable to load discussion feed:', error)
    if (isMissingPublishingSchema(error)) return (
      <div className="min-h-screen bg-gray-50"><AppNavbar active="feed" />
        <main className="max-w-5xl mx-auto p-6 space-y-6"><DatabaseUpgradeNotice /><DocumentFeed /></main>
      </div>
    )
    throw new Error(`Unable to load discussion feed: ${error.message}`)
  }
  const [contexts, selected] = await Promise.all([
    getFeedContexts(),
    filters.context_table && filters.context_id ? getFeedContext(filters.context_table, filters.context_id) : Promise.resolve(null),
  ])
  if (filters.context_id && !selected) notFound()
  if (selected && !contexts.some(item => item.id === selected.id)) contexts.unshift(selected)
  const related = selected ? await getRelatedFeedContexts(selected) : []
  const { data: following, error: followError } = selected
    ? await db.from('follows').select('id').eq('profile_id', user.id).eq('entity_id', selected.id).maybeSingle()
    : { data: null, error: null }
  if (followError) throw new Error(followError.message)
  const rows = z.array(DiscussionCard).parse(data)
  const posts = rows.slice(0, 20)
  function pageHref(page: number) {
    const query = new URLSearchParams({ mode: filters.mode, page: String(page) })
    if (selected) { query.set('context_table', selected.table); query.set('context_id', selected.id) }
    return `/feed?${query}`
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <AppNavbar active="feed" />
      <main className="max-w-7xl mx-auto p-4 md:p-6">
        <h1 className="text-2xl font-semibold mb-4">{selected ? selected.label : 'Feeds'}</h1>
        <nav aria-label="Separate feeds" className="flex flex-wrap gap-2 mb-6">
          {FeedMode.options.map(mode => <Link key={mode} href={`/feed?mode=${mode}`} aria-current={filters.mode === mode && !selected ? 'page' : undefined}
            className={`capitalize rounded-full border px-4 py-2 text-sm ${filters.mode === mode && !selected ? 'bg-blue-600 text-white' : 'bg-white'}`}>{mode}</Link>)}
        </nav>
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] gap-6">
          <div className="space-y-4 min-w-0">
            {selected && <section className="bg-white border rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div><Link href={selected.href} className="text-blue-700">Open {selected.table}: {selected.label}</Link><p className="text-xs text-gray-500">Context access applies to every post and reply.</p></div>
              <FollowButton key={selected.id} entityId={selected.id} entityKind={selected.table === 'calendars' ? 'calendar' : selected.table.slice(0, -1)} initialFollowing={Boolean(following)} initialCount={0} />
            </section>}
            {filters.mode === 'documents' ? <DocumentFeed /> : <>
              <PostComposer key={selected?.id ?? 'home'} contexts={contexts} initialContext={selected ?? undefined} />
              {filters.mode === 'following' && <p className="text-sm text-gray-600">Posts from people and contexts you follow, including inserted documents you follow. Access is checked separately.</p>}
              {posts.length === 0 && <p className="bg-white border rounded-xl p-8 text-gray-500">No posts in this feed yet.</p>}
              {posts.map(post => <article key={post.id} className="bg-white border rounded-xl p-5 space-y-3">
                <div className="text-xs text-gray-500 flex flex-wrap gap-2"><span>{post.kind === 'blog' ? 'Blog' : 'Thread'}</span><span>{post.author ?? 'Member'}</span><time dateTime={post.created_at}>{new Date(post.created_at).toLocaleString()}</time>{post.is_locked && <span>Locked</span>}</div>
                <h2 className="text-xl font-semibold"><Link href={`/threads/${post.id}`} className="hover:text-blue-700">{post.title}</Link></h2>
                <p className="text-gray-700 whitespace-pre-wrap break-words">{post.body}{post.body.length === 500 ? '...' : ''}</p>
                <div className="flex flex-wrap gap-4 text-sm"><Link href={`/threads/${post.id}`} className="text-blue-700">{post.reply_count} replies · Read {post.kind === 'blog' ? 'post' : 'thread'}</Link>
                  {post.context_table && post.context_id && <Link href={contextFeedHref(post.context_table, post.context_id)} className="text-gray-500">{contexts.find(item => item.id === post.context_id)?.label ?? `${post.context_table} feed`}</Link>}
                </div>
              </article>)}
              <nav aria-label="Feed pagination" className="flex gap-4 text-blue-700">
                {filters.page > 0 && <Link href={pageHref(filters.page - 1)}>Newer</Link>}
                {rows.length > 20 && filters.page < 1000 && <Link href={pageHref(filters.page + 1)}>Older</Link>}
              </nav>
            </>}
          </div>
          <FeedSidebar contexts={contexts} activeId={selected?.id} related={related} />
        </div>
      </main>
    </div>
  )
}
