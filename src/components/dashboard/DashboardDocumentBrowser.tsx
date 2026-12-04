'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { renderItem } from '@/components/documents/DocumentEditor'
import type { DocumentItem } from '@/components/documents/DocumentEditor'

type Document = {
  id: string
  title: string
  visibility: string
  description: string | null
  folder_id: string | null
  created_at: string
}

type Folder = {
  id: string
  name: string
}

export default function DashboardDocumentBrowser({
  initialDocuments,
  initialItems,
  folders,
  folderId,
  selectedFolderName,
}: {
  initialDocuments: Document[]
  initialItems: DocumentItem[]
  folders: Folder[]
  folderId?: string
  selectedFolderName?: string | null
}) {
  const [documents, setDocuments] = useState<Document[]>(initialDocuments)
  const [activeDocumentId, setActiveDocumentId] = useState<string | null>(initialDocuments[0]?.id ?? null)
  const [newTitle, setNewTitle] = useState('')
  const [newFolderId, setNewFolderId] = useState(folderId ?? '')
  const [creating, setCreating] = useState(false)
  const [movingDocId, setMovingDocId] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  const activeDocument = documents.find(doc => doc.id === activeDocumentId) ?? documents[0] ?? null
  const itemsByDocumentId = initialItems.reduce<Record<string, DocumentItem[]>>((accumulator, item) => {
    const documentId = typeof item.content?.document_id === 'string'
      ? item.content.document_id
      : null
    if (!documentId) return accumulator
    accumulator[documentId] = [...(accumulator[documentId] ?? []), item]
    return accumulator
  }, {})
  const activeDocumentItems = activeDocument ? (itemsByDocumentId[activeDocument.id] ?? []) : []

  function folderName(folder_id: string | null) {
    if (!folder_id) return 'Unfiled'
    return folders.find(folder => folder.id === folder_id)?.name ?? 'Unknown folder'
  }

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
      body: JSON.stringify({ folder_id: nextFolderId || null }),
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

  return (
    <div className="space-y-4">
      {selectedFolderName && folderId && (
        <div className="bg-white border rounded-lg p-3 flex items-center justify-between">
          <p className="text-sm text-gray-700">
            Viewing folder: <span className="font-medium text-gray-900">{selectedFolderName}</span>
          </p>
          <Link
            href="/dashboard"
            className="text-xs text-blue-600 hover:text-blue-700 font-medium transition-colors"
          >
            Show all documents
          </Link>
        </div>
      )}

      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-gray-900">
          Documents
          <span className="ml-2 text-sm font-normal text-gray-400">
            ({documents.length})
          </span>
        </h2>
        <button
          onClick={() => setShowForm(!showForm)}
          className="bg-blue-600 text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-blue-700 transition-colors"
        >
          + New document
        </button>
      </div>

      {showForm && (
        <form onSubmit={createDocument} className="bg-white border rounded-lg p-4">
          {error && <p className="text-red-600 text-sm mb-3">{error}</p>}
          <div className="flex gap-2">
            <input
              type="text"
              value={newTitle}
              onChange={e => setNewTitle(e.target.value)}
              placeholder="Document title"
              autoFocus
              className="flex-1 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <select
              value={newFolderId}
              onChange={e => setNewFolderId(e.target.value)}
              className="border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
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
              className="bg-blue-600 text-white px-4 py-2 rounded text-sm font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors"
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
              className="text-gray-500 hover:text-gray-700 px-3 py-2 text-sm transition-colors"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {error && !showForm && (
        <p className="text-red-600 text-sm">{error}</p>
      )}

      {documents.length === 0 ? (
        <div className="bg-white border rounded-lg p-12 text-center">
          <div className="text-4xl mb-3">📄</div>
          <p className="text-gray-500 text-sm">
            No documents yet. Create one to get started.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.9fr)] xl:items-start">
          <div className="bg-white border rounded-xl p-5 sticky top-6 max-h-[calc(100vh-4rem)] overflow-y-auto">
            {activeDocument && (
              <>
                <div className="flex items-start justify-between gap-3 mb-4">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">
                      Active document
                    </p>
                    <h3 className="text-2xl font-bold text-gray-900 wrap-break-word">
                      {activeDocument.title}
                    </h3>
                    <p className="text-sm text-gray-500 mt-2">
                      {activeDocument.description?.trim() || 'No description yet.'}
                    </p>
                  </div>
                  <span className="text-xs text-gray-500 border border-gray-200 rounded-full px-2 py-1 shrink-0">
                    {activeDocument.visibility}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 mb-5">
                  <div className="rounded-lg bg-gray-50 px-3 py-2">
                    <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Folder</p>
                    <p className="text-sm text-gray-700 mt-1">{folderName(activeDocument.folder_id)}</p>
                  </div>
                  <div className="rounded-lg bg-gray-50 px-3 py-2">
                    <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Created</p>
                    <p className="text-sm text-gray-700 mt-1">{new Date(activeDocument.created_at).toLocaleDateString()}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Link
                    href={`/documents/${activeDocument.id}`}
                    className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors"
                  >
                    Open document
                  </Link>
                  <button
                    type="button"
                    onClick={() => renameDocument(activeDocument)}
                    className="px-3 py-2 rounded-lg text-sm text-gray-600 hover:text-gray-900 hover:bg-gray-100 transition-colors"
                  >
                    Rename
                  </button>
                </div>

                <div className="mt-6 pt-5 border-t border-gray-100 space-y-3">
                  {activeDocumentItems.length === 0 ? (
                    <p className="text-sm text-gray-400 italic">
                      No content yet.
                    </p>
                  ) : (
                    activeDocumentItems.map((item, index) => {
                      const itemType = typeof item?.type === 'string' ? item.type : 'text'
                      const itemId = typeof item?.id === 'string' ? item.id : `preview-${index}`

                      return (
                        <div
                          key={itemId}
                          className={itemType === 'divider' ? '' : 'bg-gray-50 border border-gray-100 rounded-xl p-4'}
                        >
                          {itemType !== 'divider' && itemType !== 'heading' && (
                            <p className="text-xs text-gray-400 uppercase tracking-wide mb-2 font-medium">
                              {itemType.replace(/_/g, ' ')}
                            </p>
                          )}
                          {renderItem({ ...item, type: itemType })}
                        </div>
                      )
                    })
                  )}
                </div>
              </>
            )}
          </div>

          <div className="bg-white border rounded-xl p-3 space-y-2">
            {documents.map(doc => (
              <div
                key={doc.id}
                role="button"
                tabIndex={0}
                onClick={() => setActiveDocumentId(doc.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setActiveDocumentId(doc.id)
                  }
                }}
                className={
                  `w-full text-left border rounded-lg px-4 py-3 transition-colors cursor-pointer ${activeDocument?.id === doc.id ? 'border-blue-400 bg-blue-50' : 'border-gray-200 hover:border-blue-300'}`
                }
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">
                      {doc.title}
                    </p>
                    <p className="text-xs text-gray-400 mt-1">
                      {doc.visibility} · {folderName(doc.folder_id)} · {new Date(doc.created_at).toLocaleDateString()}
                    </p>
                    {doc.description && (
                      <p className="text-xs text-gray-500 mt-2 line-clamp-2">
                        {doc.description}
                      </p>
                    )}
                  </div>
                  <div
                    onClick={e => e.stopPropagation()}
                    className="flex items-center gap-2 shrink-0"
                  >
                    <button
                      type="button"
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
                      className="border border-gray-300 rounded px-2 py-1 text-xs text-gray-600 bg-white"
                    >
                      <option value="">Unfiled</option>
                      {folders.map(folder => (
                        <option key={folder.id} value={folder.id}>
                          {folder.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}