import { notFound } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import DocumentEditor from '@/components/documents/DocumentEditor'
import ShareButton from '@/components/documents/ShareButton'
import VisibilitySelect from '@/components/documents/VisibilitySelect'
import EntityStandingPanel from '@/components/standing/EntityStandingPanel'
import EngagementBar from '@/components/engagement/EngagementBar'
import TagPicker from '@/components/tags/TagPicker'
import { contextFeedHref } from '@/lib/discussions'
import { z } from 'zod'

export default async function DocumentPanel({ id, userId, dashboard = false }: {
  id: string
  userId: string
  dashboard?: boolean
}) {
  if (!z.string().uuid().safeParse(id).success) notFound()
  const supabase = await createClient()
  const { data: document, error: documentError } = await supabase
    .from('documents').select('*').eq('id', id).is('deleted_at', null).maybeSingle()
  if (documentError) throw new Error(`Unable to load document: ${documentError.message}`)
  if (!document) notFound()

  const [itemsResult, sharingResult, tagsResult] = await Promise.all([
    supabase.from('document_items').select('*').eq('document_id', id)
      .is('deleted_at', null).order('order_key', { ascending: true, nullsFirst: false }),
    supabase.rpc('can_manage_entity', { p_table: 'documents', p_id: id }),
    supabase.rpc('get_entity_tags', { p_entity_id: id }),
  ])
  if (itemsResult.error) throw new Error(`Unable to load document content: ${itemsResult.error.message}`)
  if (sharingResult.error) console.error('Unable to check document sharing access:', sharingResult.error)
  if (tagsResult.error) throw new Error(`Unable to load document tags: ${tagsResult.error.message}`)

  const folderPath: { id: string; name: string; parent_id: string | null }[] = []
  const visited = new Set<string>()
  let folderId: string | null = document.folder_id
  while (folderId) {
    if (visited.has(folderId)) {
      console.error('Cycle detected in document folder path:', document.id)
      break
    }
    visited.add(folderId)
    const { data: folder, error } = await supabase.from('folders')
      .select('id, name, parent_id').eq('id', folderId).is('deleted_at', null).maybeSingle()
    if (error) throw new Error(`Unable to load document folder path: ${error.message}`)
    if (!folder) break
    folderPath.unshift(folder)
    folderId = folder.parent_id
  }
  const parentFolder = folderPath[folderPath.length - 1]
  const tagContexts = parentFolder
    ? [{ id: parentFolder.id, kind: 'folder', label: `📁 ${parentFolder.name}` }]
    : []
  const isOwner = document.owner_id === userId

  return (
    <div className="space-y-4">
      <nav aria-label="Breadcrumb">
        <ol className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
          <li><Link href="/dashboard?tab=posts" className="text-blue-700 hover:underline">Home</Link></li>
          {folderPath.map(folder => (
            <li key={folder.id} className="flex items-center gap-2 min-w-0">
              <span aria-hidden="true">/</span>
              <Link href={`/dashboard?tab=posts&folder=${folder.id}`} className="text-blue-700 hover:underline wrap-break-word">{folder.name}</Link>
            </li>
          ))}
          <li className="flex items-center gap-2 min-w-0">
            <span aria-hidden="true">/</span>
            <Link href={dashboard ? `/dashboard?tab=posts&document=${document.id}` : `/documents/${document.id}`} aria-current="page" className="font-medium text-gray-900 hover:underline wrap-break-word">{document.title}</Link>
          </li>
        </ol>
      </nav>
      <div className="flex flex-wrap items-center gap-4">
        <h1 className="text-sm font-medium text-gray-900 min-w-0 flex-1 wrap-break-word">{document.title}</h1>
        {isOwner ? <VisibilitySelect documentId={document.id} initialVisibility={document.visibility} /> :
          <span className="text-xs text-gray-600 border border-gray-200 rounded px-2 py-1">{document.visibility}</span>}
        {(isOwner || sharingResult.data) && <ShareButton entityTable="documents" entityId={document.id} />}
        <EntityStandingPanel entityId={document.id} entityKind="document" />
        <div className="bg-white border rounded-lg p-4">
          <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Tags</h3>
          <TagPicker entityId={document.id} entityKind="document" initialTags={tagsResult.data ?? []} editable={isOwner} localContexts={tagContexts} />
        </div>
      </div>
      <div>
        <Link href={contextFeedHref('documents', document.id)} className="inline-block mb-3 text-blue-700 text-sm">Document posts and discussions</Link>
        <EngagementBar entityId={document.id} entityKind="document" />
      </div>
      <DocumentEditor key={document.id} document={document} initialItems={itemsResult.data ?? []} />
    </div>
  )
}
