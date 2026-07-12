'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

type Document = {
  id: string
  title: string
  visibility: string
  folder_id: string | null
  created_at: string
}

export default function DocumentList({
  initialDocuments,
  folderId,
}: {
  initialDocuments: Document[]
  folderId?: string
}) {
  const [documents, setDocuments] = useState<Document[]>(initialDocuments)
  const [newTitle, setNewTitle] = useState('')
  const [creating, setCreating] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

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
        folder_id: folderId ?? null,
        visibility: 'private',
      }),
    })

    const data = await res.json()

    if (!res.ok) {
      setError(data.error || 'Failed to create document')
      setCreating(false)
      return
    }

    setDocuments(prev => [data, ...prev])
    setNewTitle('')
    setShowForm(false)
    setCreating(false)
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
              <div className="flex items-center gap-3">
                <span className="text-xl">📄</span>
                <div>
                  <p className="text-sm font-medium text-gray-900">
                    {doc.title}
                  </p>
                  <p className="text-xs text-gray-400">
                    {doc.visibility} ·{' '}
                    {new Date(doc.created_at).toLocaleDateString()}
                  </p>
                </div>
              </div>
              <span className="text-gray-300 text-sm">→</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}