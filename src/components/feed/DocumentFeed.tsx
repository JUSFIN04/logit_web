import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import FeedView from '@/components/feed/FeedView'
import { formatMoney, invoiceTotals } from '@/components/documents/Invoice'

function itemPreview(type: string, content: Record<string, unknown> | null) {
  if (!content) return null

  if (type === 'invoice') {
    const { total } = invoiceTotals(content)
    const number = typeof content.number === 'string' && content.number ? ` #${content.number}` : ''
    return `🧾 Invoice${number} · ${formatMoney(total, content.currency)}`
  }

  const textLikeKeys = ['text', 'question', 'definition', 'note', 'caption', 'label', 'code', 'url']
  for (const key of textLikeKeys) {
    const value = content[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }

  if (type === 'checklist' && Array.isArray(content.items) && content.items.length > 0) {
    const first = content.items[0] as { text?: unknown }
    if (typeof first?.text === 'string' && first.text.trim()) return first.text.trim()
  }

  if (type === 'table' && Array.isArray(content.headers)) {
    const headers = (content.headers as unknown[]).filter(
      (h): h is string => typeof h === 'string' && h.trim() !== ''
    )
    if (headers.length > 0) return `📊 ${headers.join(' · ')}`
  }

  return null
}

function isFeedPreviewItem(content: Record<string, unknown> | null) {
  return Boolean(content && content.feed_preview === true)
}

export default async function DocumentFeed() {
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

  const docIds = (documents ?? []).map(doc => doc.id)
  const { data: items } = docIds.length
    ? await supabase
        .from('document_items')
        .select('document_id, type, content, order_key, created_at')
        .in('document_id', docIds)
        .is('deleted_at', null)
        .order('order_key', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: true })
    : { data: [] }

  const firstPreviewByDoc = new Map<string, string>()
  const previewsByDoc = new Map<string, string[]>()
  const chosenPreviewItemByDoc = new Map<string, { type: string; content: Record<string, unknown> | null }>()
  const firstItemByDoc = new Map<string, { type: string; content: Record<string, unknown> | null }>()
  const itemCountByDoc = new Map<string, number>()
  for (const item of items ?? []) {
    itemCountByDoc.set(item.document_id, (itemCountByDoc.get(item.document_id) ?? 0) + 1)
    if (!firstItemByDoc.has(item.document_id)) {
      firstItemByDoc.set(item.document_id, {
        type: item.type,
        content: item.content as Record<string, unknown> | null,
      })
    }

    const content = item.content as Record<string, unknown> | null
    if (isFeedPreviewItem(content) && !chosenPreviewItemByDoc.has(item.document_id)) {
      chosenPreviewItemByDoc.set(item.document_id, {
        type: item.type,
        content,
      })
    }

    const preview = itemPreview(item.type, item.content as Record<string, unknown> | null)
    if (!preview) continue

    if (!firstPreviewByDoc.has(item.document_id)) {
      firstPreviewByDoc.set(item.document_id, preview)
    }

    const next = previewsByDoc.get(item.document_id) ?? []
    if (next.length < 8 && !next.includes(preview)) {
      previewsByDoc.set(item.document_id, [...next, preview])
    }
  }

  // recent events for activity
  type FeedTag = { tag_id: string; code: string; label: string; category: string; color: string | null; scope: string }
  const tagsByDoc = new Map<string, FeedTag[]>()
  if (docIds.length) {
    // RLS on entity_tags/tags hides private and out-of-context local tags
    const { data: docTags } = await supabase
      .from('entity_tags')
      .select('entity_id, tags ( id, code, label, category, color, scope, is_active )')
      .in('entity_id', docIds)
    for (const row of docTags ?? []) {
      const t = (Array.isArray(row.tags) ? row.tags[0] : row.tags) as
        { id: string; code: string; label: string; category: string; color: string | null; scope: string; is_active: boolean } | null
      if (!t?.is_active) continue
      const list = tagsByDoc.get(row.entity_id) ?? []
      list.push({ tag_id: t.id, code: t.code, label: t.label, category: t.category, color: t.color, scope: t.scope })
      tagsByDoc.set(row.entity_id, list)
    }
  }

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
    <section aria-label="Document feed">
        <FeedView
          documents={(documents ?? []).map((doc) => ({
            ...doc,
            preview: firstPreviewByDoc.get(doc.id) ?? null,
            previews: previewsByDoc.get(doc.id) ?? [],
            previewItem:
              chosenPreviewItemByDoc.get(doc.id) ??
              ((itemCountByDoc.get(doc.id) ?? 0) === 1
                ? (firstItemByDoc.get(doc.id) ?? null)
                : null),
            profiles: Array.isArray(doc.profiles)
              ? doc.profiles[0]
              : doc.profiles,
            folders: Array.isArray(doc.folders)
              ? doc.folders[0]
              : doc.folders,
            tags: tagsByDoc.get(doc.id) ?? [],
          }))}
          events={(events ?? []).map((event) => ({
            ...event,
            profiles: Array.isArray(event.profiles)
              ? event.profiles[0]
              : event.profiles,
          }))}
          currentUserId={user.id}
        />
    </section>
  )
}