import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { ContextTable, contextFeedHref } from '@/lib/discussions'
import { getFeedContext, getFeedContexts, getRelatedFeedContexts } from '@/lib/feed-contexts'
import AppNavbar from '@/components/navigation/AppNavbar'
import FeedSidebar from '@/components/feed/FeedSidebar'
import ThreadDiscussion from '@/components/feed/ThreadDiscussion'
import ShareButton from '@/components/documents/ShareButton'
import DatabaseUpgradeNotice, { isMissingPublishingSchema } from '@/components/feed/DatabaseUpgradeNotice'

export default async function ThreadPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ page?: string }>
}) {
  const { id } = await params
  const pageValue = z.coerce.number().int().min(0).max(1000).safeParse((await searchParams).page ?? 0)
  if (!z.string().uuid().safeParse(id).success || !pageValue.success) notFound()
  const page = pageValue.data
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(`/threads/${id}`)}`)
  const { data: post, error } = await db.from('discussion_posts').select(
    'id, title, body, kind, author_id, context_table, context_id, document_id, is_locked, created_at',
  ).eq('id', id).maybeSingle()
  if (error) {
    console.error('Unable to load discussion:', error)
    if (isMissingPublishingSchema(error)) return (
      <div className="min-h-screen bg-gray-50"><AppNavbar active="feed" /><main className="max-w-4xl mx-auto p-6"><DatabaseUpgradeNotice /></main></div>
    )
    throw new Error(error.message)
  }
  if (!post) notFound()
  const contextTable = post.context_table ? ContextTable.parse(post.context_table) : null
  const [contexts, context, permissionResult, replyResult, documentResult] = await Promise.all([
    getFeedContexts(),
    contextTable && post.context_id ? getFeedContext(contextTable, post.context_id) : Promise.resolve(null),
    db.rpc('get_discussion_permissions', { p_id: id }),
    db.from('discussion_replies').select('id, author_id, parent_id, body, deleted_at, created_at')
      .eq('post_id', id).order('created_at').order('id').range(page * 100, page * 100 + 100),
    post.document_id ? db.from('documents').select('id, title, description')
      .eq('id', post.document_id).is('deleted_at', null).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ])
  for (const result of [permissionResult, replyResult, documentResult]) if (result.error) throw new Error(result.error.message)
  if (context && !contexts.some(item => item.id === context.id)) contexts.unshift(context)
  const related = context ? await getRelatedFeedContexts(context) : []
  const insertedDocument = documentResult.data
  if (insertedDocument && !related.some(item => item.id === insertedDocument.id)) {
    related.push({ id: insertedDocument.id, table: 'documents', label: insertedDocument.title, href: `/documents/${insertedDocument.id}` })
  }
  const permissions = z.object({ can_reply: z.boolean(), can_manage: z.boolean() }).parse(permissionResult.data)
  const replies = replyResult.data ?? []
  const authorIds = [...new Set([post.author_id, ...replies.map(reply => reply.author_id)])]
  const { data: profiles, error: profileError } = await db.from('profiles').select('id, username, display_name').in('id', authorIds)
  if (profileError) throw new Error(profileError.message)
  const names = new Map((profiles ?? []).map(profile => [profile.id, profile.display_name || profile.username]))
  const { data: canShare, error: shareError } = documentResult.data
    ? await db.rpc('can_manage_entity', { p_table: 'documents', p_id: documentResult.data.id }) : { data: false, error: null }
  if (shareError) throw new Error(shareError.message)

  return (
    <div className="min-h-screen bg-gray-50">
      <AppNavbar active="feed" />
      <main className="max-w-7xl mx-auto p-4 md:p-6 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] gap-6">
        <div className="space-y-5 min-w-0">
          <Link href={context ? contextFeedHref(context.table, context.id) : '/feed'} className="text-blue-700 text-sm">Back to {context?.label ?? 'feeds'}</Link>
          <article className="bg-white border rounded-xl p-6 space-y-4">
            <p className="text-sm text-gray-500">{post.kind === 'blog' ? 'Blog post' : 'Forum thread'} · {names.get(post.author_id) ?? 'Member'} · {new Date(post.created_at).toLocaleString()}</p>
            <h1 className="text-3xl font-semibold break-words">{post.title}</h1>
            <p className="whitespace-pre-wrap break-words text-gray-700">{post.body}</p>
            {post.document_id && (documentResult.data ? <section className="bg-blue-50 border rounded-lg p-4 space-y-2" aria-label="Document insert">
              <Link href={`/documents/${documentResult.data.id}`} className="font-semibold text-blue-700">{documentResult.data.title}</Link>
              {documentResult.data.description && <p className="text-sm">{documentResult.data.description}</p>}
              <p className="text-xs text-gray-500">Open to view, edit, or collaborate according to your existing document permissions.</p>
              {canShare && <ShareButton entityTable="documents" entityId={documentResult.data.id} />}
            </section> : <p className="text-sm text-gray-500">An inserted document is unavailable or requires separate access.</p>)}
          </article>
          <ThreadDiscussion post={post} replies={replies.slice(0, 100).map(reply => ({ ...reply, author: names.get(reply.author_id) ?? null }))} currentUserId={user.id} canReply={permissions.can_reply} canManage={permissions.can_manage} />
          <nav aria-label="Reply pagination" className="flex gap-4 text-blue-700">
            {page > 0 && <Link href={`/threads/${id}?page=${page - 1}`}>Earlier replies</Link>}
            {replies.length > 100 && page < 1000 && <Link href={`/threads/${id}?page=${page + 1}`}>More replies</Link>}
          </nav>
        </div>
        <FeedSidebar contexts={contexts} activeId={context?.id ?? post.document_id ?? undefined} related={related} />
      </main>
    </div>
  )
}
