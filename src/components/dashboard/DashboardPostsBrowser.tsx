'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { renderItem, type DocumentItem } from '@/components/documents/DocumentEditor'
import ShareButton from '@/components/documents/ShareButton'
import { sendJson } from '@/lib/client-json'
import { contextFeedHref } from '@/lib/discussions'
import PostsSplitView from '@/components/dashboard/PostsSplitView'

type Folder = {
  id: string
  name: string
  parent_id: string | null
  visibility: string
  created_at: string
}

type Document = {
  id: string
  title: string
  description: string | null
  folder_id: string | null
  visibility: string
  created_at: string
}

type FeedEntry =
  | { kind: 'folder'; item: Folder }
  | { kind: 'document'; item: Document }

const actionClass = 'text-sm font-medium text-blue-700 hover:text-blue-900 hover:underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 rounded'

export default function DashboardPostsBrowser({
  folders,
  documents,
  documentItems,
  folderId,
  shareableFolderIds,
}: {
  folders: Folder[]
  documents: Document[]
  documentItems: DocumentItem[]
  folderId?: string
  shareableFolderIds: string[]
}) {
  const router = useRouter()
  const [creatingKind, setCreatingKind] = useState<'document' | 'folder' | null>(null)
  const [name, setName] = useState('')
  const [newFolderId, setNewFolderId] = useState(folderId ?? '')
  const [saving, setSaving] = useState(false)
  const [movingDocId, setMovingDocId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selectedPostKey, setSelectedPostKey] = useState<string | null>(null)
  const selectedFolder = folders.find(folder => folder.id === folderId)
  const folderPath: Folder[] = []
  const visited = new Set<string>()
  let pathFolder = selectedFolder
  while (pathFolder && !visited.has(pathFolder.id)) {
    visited.add(pathFolder.id)
    folderPath.unshift(pathFolder)
    pathFolder = folders.find(folder => folder.id === pathFolder?.parent_id)
  }
  const feed: FeedEntry[] = [
    ...folders.filter(folder => !folderId || folder.parent_id === folderId)
      .map((item): FeedEntry => ({ kind: 'folder', item })),
    ...documents.filter(document => !folderId || document.folder_id === folderId)
      .map((item): FeedEntry => ({ kind: 'document', item })),
  ].sort((a, b) => b.item.created_at.localeCompare(a.item.created_at)
    || a.kind.localeCompare(b.kind) || a.item.id.localeCompare(b.item.id))
  const selectedPost = feed.find(entry => `${entry.kind}-${entry.item.id}` === selectedPostKey) ?? feed[0]
  const itemsByDocumentId = new Map<string, DocumentItem[]>()
  for (const item of documentItems) {
    const documentId = item.content?.document_id
    if (typeof documentId !== 'string') continue
    const items = itemsByDocumentId.get(documentId) ?? []
    items.push(item)
    itemsByDocumentId.set(documentId, items)
  }

  function folderName(id: string | null) {
    return id ? folders.find(folder => folder.id === id)?.name ?? 'Unknown folder' : 'Unfiled'
  }

  function showCreation(kind: 'document' | 'folder') {
    setCreatingKind(kind)
    setName('')
    setNewFolderId(folderId ?? '')
    setError(null)
  }

  async function createPost(event: React.FormEvent) {
    event.preventDefault()
    if (!name.trim() || !creatingKind) return
    setSaving(true)
    setError(null)
    try {
      await sendJson(creatingKind === 'folder' ? '/api/folders' : '/api/documents', 'POST',
        creatingKind === 'folder'
          ? { name: name.trim(), parent_id: newFolderId || null, visibility: 'private' }
          : { title: name.trim(), folder_id: newFolderId || null, visibility: 'private' })
      setCreatingKind(null)
      setName('')
      router.refresh()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to create post')
    } finally {
      setSaving(false)
    }
  }

  async function rename(kind: 'folder' | 'document', id: string, currentName: string) {
    const nextName = window.prompt(`Rename ${kind}`, currentName)?.trim()
    if (!nextName || nextName === currentName) return
    setError(null)
    try {
      await sendJson(`/api/${kind === 'folder' ? 'folders' : 'documents'}/${id}`, 'PATCH',
        kind === 'folder' ? { name: nextName } : { title: nextName })
      router.refresh()
    } catch (error) {
      setError(error instanceof Error ? error.message : `Unable to rename ${kind}`)
    }
  }

  async function moveDocument(id: string, nextFolderId: string) {
    setMovingDocId(id)
    setError(null)
    try {
      await sendJson(`/api/documents/${id}`, 'PATCH', { folder_id: nextFolderId || null })
      router.refresh()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to move document')
    } finally {
      setMovingDocId(null)
    }
  }

  return (
    <section aria-label="Posts feed" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Posts <span className="text-sm font-normal text-gray-600">({feed.length})</span></h2>
          <p className="text-sm text-gray-600">Folders and documents / Newest first</p>
        </div>
        <button type="button" onClick={() => showCreation('document')} disabled={saving} className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50">+ New post</button>
      </div>

      <nav aria-label="Breadcrumb">
        <ol className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
          <li><Link href="/dashboard?tab=posts" aria-current={!selectedFolder ? 'page' : undefined} className="text-blue-700 hover:underline">Home</Link></li>
          {folderPath.map(folder => (
            <li key={folder.id} className="flex items-center gap-2 min-w-0">
              <span aria-hidden="true">/</span>
              <Link href={`/dashboard?tab=posts&folder=${folder.id}`} aria-current={folder.id === folderId ? 'page' : undefined} className="text-blue-700 hover:underline wrap-break-word">{folder.name}</Link>
            </li>
          ))}
        </ol>
      </nav>

      {selectedFolder && (
        <div className="bg-white border rounded-xl p-4 space-y-3">
          <p className="text-sm text-gray-700">Viewing folder: <span className="font-semibold text-gray-900">{selectedFolder.name}</span></p>
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/dashboard?tab=posts" className={actionClass}>Show all posts</Link>
            {selectedFolder.parent_id && <Link href={`/dashboard?tab=posts&folder=${selectedFolder.parent_id}`} className={actionClass}>Parent folder</Link>}
            <button type="button" onClick={() => rename('folder', selectedFolder.id, selectedFolder.name)} className={actionClass}>Rename folder</button>
            {shareableFolderIds.includes(selectedFolder.id) && <ShareButton entityTable="folders" entityId={selectedFolder.id} />}
            <Link href={contextFeedHref('folders', selectedFolder.id)} className={actionClass}>Posts and discussions</Link>
          </div>
        </div>
      )}

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {creatingKind && (
        <form onSubmit={createPost} className="bg-white border rounded-xl p-4 space-y-3">
          <label className="block text-sm font-medium text-gray-900">
            Post type
            <select
              value={creatingKind}
              onChange={event => {
                setCreatingKind(event.target.value === 'folder' ? 'folder' : 'document')
                setError(null)
              }}
              disabled={saving}
              className="mt-1 w-full border border-gray-300 rounded px-3 py-2 text-sm"
            >
              <option value="document">Document</option>
              <option value="folder">Folder</option>
            </select>
          </label>
          <label className="block text-sm font-medium text-gray-900">
            {creatingKind === 'folder' ? 'Folder name' : 'Post title'}
            <input autoFocus required maxLength={creatingKind === 'folder' ? 255 : 500} value={name} onChange={event => setName(event.target.value)} disabled={saving} className="mt-1 w-full border border-gray-300 rounded px-3 py-2 text-sm" />
          </label>
          <label className="block text-sm font-medium text-gray-900">
            {creatingKind === 'folder' ? 'Parent folder' : 'Folder'}
            <select value={newFolderId} onChange={event => setNewFolderId(event.target.value)} disabled={saving} className="mt-1 w-full border border-gray-300 rounded px-3 py-2 text-sm">
              <option value="">{creatingKind === 'folder' ? 'No parent folder' : 'Unfiled'}</option>
              {folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
            </select>
          </label>
          <div className="flex items-center gap-3">
            <button type="submit" disabled={saving || !name.trim()} className="bg-blue-600 text-white px-4 py-2 rounded text-sm font-medium disabled:opacity-50">{saving ? 'Creating...' : 'Create'}</button>
            <button type="button" disabled={saving} onClick={() => { setCreatingKind(null); setError(null) }} className={actionClass}>Cancel</button>
          </div>
        </form>
      )}

      {feed.length === 0 ? (
        <div className="bg-white border rounded-xl p-12 text-center text-sm text-gray-600">
          {folderId ? 'No documents or subfolders here yet.' : 'No posts yet. Create a folder or document to get started.'}
        </div>
      ) : (
        <PostsSplitView
          feed={<section id="dashboard-post-feed" aria-label="Feed list" className="min-w-0 bg-white border rounded-xl p-3 space-y-2 md:sticky md:top-6 md:max-h-[calc(100vh-4rem)] md:overflow-y-auto">
            <h3 className="text-sm font-semibold text-gray-900 px-2 py-1">Feed list</h3>
            {feed.map(entry => {
              const key = `${entry.kind}-${entry.item.id}`
              const selected = selectedPost?.kind === entry.kind && selectedPost.item.id === entry.item.id
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={selected}
                  aria-controls="dashboard-post-preview"
                  onClick={() => setSelectedPostKey(key)}
                  className={`block w-full text-left border rounded-lg p-3 transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 ${selected ? 'border-blue-400 bg-blue-50' : 'border-gray-200 hover:border-blue-300'}`}
                >
                  <span className="block text-xs font-semibold text-gray-600 uppercase tracking-wide">{entry.kind}</span>
                  <span className="block text-sm font-medium text-gray-900 wrap-break-word mt-1">{entry.kind === 'folder' ? entry.item.name : entry.item.title}</span>
                  <span className="block text-xs text-gray-600 mt-1">{entry.item.visibility} / {new Date(entry.item.created_at).toLocaleDateString()}</span>
                  {entry.kind === 'document' && entry.item.description && <span className="block text-xs text-gray-600 mt-2 line-clamp-2">{entry.item.description}</span>}
                </button>
              )
            })}
          </section>}
          preview={<section id="dashboard-post-preview" aria-label="Post preview" className="min-w-0">
          {selectedPost && [selectedPost].map(entry => {
            const { item } = entry
            const title = entry.kind === 'folder' ? entry.item.name : entry.item.title
            const href = entry.kind === 'folder' ? `/dashboard?tab=posts&folder=${item.id}` : `/dashboard?tab=posts&document=${item.id}`
            return (
              <article key={`${entry.kind}-${item.id}`} className="bg-white border rounded-xl p-5 space-y-4">
                <p className="text-sm font-semibold text-gray-900">Post preview</p>
                <header className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide mb-2">{entry.kind}</p>
                    <h3 className="text-2xl font-bold text-gray-900 wrap-break-word"><Link href={href} className="hover:text-blue-700">{title}</Link></h3>
                    {entry.kind === 'document' && entry.item.description && <p className="text-sm text-gray-600 mt-2">{entry.item.description}</p>}
                  </div>
                  <span className="text-xs text-gray-600 border border-gray-200 rounded-full px-2 py-1 shrink-0">{item.visibility}</span>
                </header>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-lg bg-gray-50 px-3 py-2">
                    <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide">{entry.kind === 'folder' ? 'Parent folder' : 'Folder'}</p>
                    <p className="text-sm text-gray-700 mt-1">{entry.kind === 'folder' ? (entry.item.parent_id ? folderName(entry.item.parent_id) : 'No parent folder') : folderName(entry.item.folder_id)}</p>
                  </div>
                  <div className="rounded-lg bg-gray-50 px-3 py-2">
                    <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide">Created</p>
                    <p className="text-sm text-gray-700 mt-1"><time dateTime={item.created_at}>{new Date(item.created_at).toLocaleDateString()}</time></p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Link href={href} className={actionClass}>{entry.kind === 'folder' ? 'View folder documents' : 'Open document'}</Link>
                  <button type="button" onClick={() => rename(entry.kind, item.id, title)} className={actionClass}>Rename</button>
                  {entry.kind === 'folder' ? (
                    <>
                      {shareableFolderIds.includes(item.id) && <ShareButton entityTable="folders" entityId={item.id} />}
                      <Link href={contextFeedHref('folders', item.id)} className={actionClass}>Posts and discussions</Link>
                    </>
                  ) : (
                    <label className="text-sm text-gray-700">
                      Move to
                      <select value={entry.item.folder_id ?? ''} onChange={event => moveDocument(item.id, event.target.value)} disabled={movingDocId !== null} className="ml-2 border border-gray-300 rounded px-2 py-1 text-sm">
                        <option value="">Unfiled</option>
                        {folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
                      </select>
                    </label>
                  )}
                </div>
                {entry.kind === 'document' && (
                  <div className="pt-4 border-t border-gray-100">
                    <h4 className="text-sm font-medium text-gray-900">Content preview</h4>
                    <div className="mt-3 space-y-3">
                      {(itemsByDocumentId.get(item.id) ?? []).length === 0 ? <p className="text-sm text-gray-600 italic">No content yet.</p> :
                        itemsByDocumentId.get(item.id)?.map(contentItem => (
                          <div key={contentItem.id} className={contentItem.type === 'divider' ? '' : 'bg-gray-50 border border-gray-100 rounded-xl p-4 overflow-x-auto'}>
                            {renderItem(contentItem)}
                          </div>
                        ))}
                    </div>
                  </div>
                )}
                {entry.kind === 'folder' && (
                  <div className="pt-4 border-t border-gray-100 space-y-2">
                    <h4 className="text-sm font-medium text-gray-900">Folder contents</h4>
                    {folders.filter(folder => folder.parent_id === item.id).map(folder => (
                      <Link key={folder.id} href={`/dashboard?tab=posts&folder=${folder.id}`} className="block border rounded-lg p-3 text-sm text-blue-700 hover:bg-blue-50">{folder.name}</Link>
                    ))}
                    {documents.filter(document => document.folder_id === item.id).map(document => (
                      <Link key={document.id} href={`/dashboard?tab=posts&document=${document.id}`} className="block border rounded-lg p-3 text-sm text-blue-700 hover:bg-blue-50">{document.title}</Link>
                    ))}
                    <Link href={href} className={actionClass}>Browse this folder</Link>
                  </div>
                )}
              </article>
            )
          })}
          </section>}
        />
      )}
    </section>
  )
}
