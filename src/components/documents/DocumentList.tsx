'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import TagPicker from '@/components/tags/TagPicker'

type RowTag = { tag_id: string; code: string; label: string; category: string; color: string | null; scope: string }

type Document = {
  id: string
  title: string
  visibility: string
  folder_id: string | null
  created_at: string
}

type Folder = {
  id: string
  name: string
}

export default function DocumentList({
  initialDocuments,
  folders,
  folderId,
}: {
  initialDocuments: Document[]
  folders: Folder[]
  folderId?: string
}) {
  const [documents, setDocuments] = useState<Document[]>(initialDocuments)
  const [newTitle, setNewTitle] = useState('')
  const [newFolderId, setNewFolderId] = useState(folderId ?? '')
  const [creating, setCreating] = useState(false)
  const [movingDocId, setMovingDocId] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tagsByDoc, setTagsByDoc] = useState<Record<string, RowTag[]> | null>(null)
  const router = useRouter()

  const docIdsKey = documents.map(d => d.id).join(',')
  useEffect(() => {
    const ids = docIdsKey ? docIdsKey.split(',') : []
    if (!ids.length) { setTagsByDoc({}); return }
    createClient()
      .from('entity_tags')
      .select('entity_id, tags ( id, code, label, category, color, scope, is_active )')
      .in('entity_id', ids)
      .then(({ data }) => {
        const map: Record<string, RowTag[]> = {}
        for (const row of data ?? []) {
          const t = (Array.isArray(row.tags) ? row.tags[0] : row.tags) as
            (Omit<RowTag, 'tag_id'> & { id: string; is_active: boolean }) | null
          if (!t?.is_active) continue
          ;(map[row.entity_id] ??= []).push({
            tag_id: t.id, code: t.code, label: t.label,
            category: t.category, color: t.color, scope: t.scope,
          })
        }
        setTagsByDoc(map)
      })
  }, [docIdsKey])

  async function createDocument(e: React.FormEvent) {
    e.preventDefault()
    if (!newTitle.trim()) return

    setCreating(true)
    setError(null)

    const res = await fetch('/api/documents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: newTitle.trim(),
        folder_id: newFolderId || folderId || null,
        visibility: 'private',
      }),
    })

    const data = await res.json()

    if (!res.ok) {
      setError(data.error || 'Failed to create document')
      setCreating(false)
      return
    }

    setNewTitle('')
    setNewFolderId(folderId ?? '')
    setShowForm(false)
    setCreating(false)
    router.refresh()
  }

  async function moveDocument(docId: string, nextFolderId: string) {
    setMovingDocId(docId)
    setError(null)

    const res = await fetch(`/api/documents/${docId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        folder_id: nextFolderId || null,
      }),
    })

    const data = await res.json()
    if (!res.ok) {
      setError(data.error || 'Failed to move document')
      setMovingDocId(null)
      return
    }

    setDocuments(prev => prev.map(doc => (
      doc.id === docId
        ? { ...doc, folder_id: nextFolderId || null }
        : doc
    )))
    setMovingDocId(null)
    router.refresh()
  }

  async function renameDocument(doc: Document) {
    const nextTitle = window.prompt('Rename document', doc.title)?.trim()
    if (!nextTitle || nextTitle === doc.title) return

    setError(null)
    const res = await fetch(`/api/documents/${doc.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: nextTitle }),
    })

    const data = await res.json()
    if (!res.ok) {
      setError(data.error || 'Failed to rename document')
      return
    }

    setDocuments(prev => prev.map(item => (
      item.id === doc.id ? { ...item, title: nextTitle } : item
    )))
    router.refresh()
  }

  function folderName(folder_id: string | null) {
    if (!folder_id) return 'Unfiled'
    return folders.find(f => f.id === folder_id)?.name ?? 'Unknown folder'
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold text-gray-900">
          Documents
          <span className="ml-2 text-sm font-normal text-gray-400">
            ({documents.length})
          </span>
        </h2>
        <button
          onClick={() => setShowForm(!showForm)}
          className="bg-blue-600 text-white px-4 py-2 rounded-md
                     text-sm font-medium hover:bg-blue-700 transition-colors"
        >
          + New document
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={createDocument}
          className="bg-white border rounded-lg p-4 mb-4"
        >
          {error && (
            <p className="text-red-600 text-sm mb-3">{error}</p>
          )}
          <div className="flex gap-2">
            <input
              type="text"
              value={newTitle}
              onChange={e => setNewTitle(e.target.value)}
              placeholder="Document title"
              autoFocus
              className="flex-1 border border-gray-300 rounded px-3 py-2
                         text-sm focus:outline-none focus:ring-2
                         focus:ring-blue-500"
            />
            <select
              value={newFolderId}
              onChange={e => setNewFolderId(e.target.value)}
              className="border border-gray-300 rounded px-3 py-2 text-sm
                         focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">My Documents</option>
              {folders.map(folder => (
                <option key={folder.id} value={folder.id}>
                  {folder.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={creating || !newTitle.trim()}
              className="bg-blue-600 text-white px-4 py-2 rounded text-sm
                         font-medium hover:bg-blue-700 disabled:opacity-50
                         transition-colors"
            >
              {creating ? 'Creating...' : 'Create'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowForm(false)
                setNewTitle('')
                setNewFolderId(folderId ?? '')
                setError(null)
              }}
              className="text-gray-500 hover:text-gray-700 px-3 py-2
                         text-sm transition-colors"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {documents.length === 0 ? (
        <div className="bg-white border rounded-lg p-12 text-center">
          <div className="text-4xl mb-3">📄</div>
          <p className="text-gray-500 text-sm">
            No documents yet. Create one to get started.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {documents.map(doc => (
            <div
              key={doc.id}
              onClick={() => router.push(`/documents/${doc.id}`)}
              className="bg-white border rounded-lg px-4 py-3
                         flex items-center justify-between
                         hover:border-blue-300 cursor-pointer
                         transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-xl">📄</span>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900">
                    {doc.title}
                  </p>
                  <p className="text-xs text-gray-400">
                    {doc.visibility} · {folderName(doc.folder_id)} ·{' '}
                    {new Date(doc.created_at).toLocaleDateString()}
                  </p>
                  {tagsByDoc && (
                    <div className="mt-1.5" onClick={e => e.stopPropagation()}>
                      <TagPicker
                        entityId={doc.id}
                        entityKind="document"
                        initialTags={tagsByDoc[doc.id] ?? []}
                        localContexts={doc.folder_id
                          ? [{ id: doc.folder_id, kind: 'folder', label: `📁 ${folderName(doc.folder_id)}` }]
                          : []}
                        compact
                      />
                    </div>
                  )}
                </div>
              </div>
              <div
                onClick={e => e.stopPropagation()}
                className="flex items-center gap-2"
              >
                <button
                  onClick={() => renameDocument(doc)}
                  className="text-gray-300 hover:text-blue-500 transition-colors text-sm"
                  title="Rename document"
                >
                  ✎
                </button>
                <select
                  value={doc.folder_id ?? ''}
                  onChange={e => moveDocument(doc.id, e.target.value)}
                  disabled={movingDocId === doc.id}
                  className="border border-gray-300 rounded px-2 py-1 text-xs
                             text-gray-600 bg-white"
                >
                  <option value="">Unfiled</option>
                  {folders.map(folder => (
                    <option key={folder.id} value={folder.id}>
                      {folder.name}
                    </option>
                  ))}
                </select>
                <span className="text-gray-300 text-sm">→</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}