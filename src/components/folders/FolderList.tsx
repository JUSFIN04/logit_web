'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

type Folder = {
  id: string
  name: string
  parent_id: string | null
  visibility: string
  created_at: string
}

export default function FolderList({
  initialFolders,
  activeFolderId,
}: {
  initialFolders: Folder[]
  activeFolderId?: string
}) {
  const [folders, setFolders] = useState<Folder[]>(initialFolders)
  const [newName, setNewName] = useState('')
  const [creating, setCreating] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  async function createFolder(e: React.FormEvent) {
    e.preventDefault()
    if (!newName.trim()) return

    setCreating(true)
    setError(null)

    const res = await fetch('/api/folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: newName.trim(),
        visibility: 'private'
      })
    })

    const data = await res.json()

    if (!res.ok) {
      setError(data.error || 'Failed to create folder')
      setCreating(false)
      return
    }

    // Pull latest list so UI updates immediately without waiting for full refresh.
    const listRes = await fetch('/api/folders', { method: 'GET' })
    if (listRes.ok) {
      const latestFolders = await listRes.json()
      setFolders(latestFolders)
    }

    setNewName('')
    setShowForm(false)
    setCreating(false)
    router.refresh()
  }

  async function deleteFolder(id: string) {
    // soft delete via update (sets deleted_at)
    // for now, just remove from UI — full implementation in later migration
    setFolders(prev => prev.filter(f => f.id !== id))
  }

  async function renameFolder(folder: Folder) {
    const nextName = window.prompt('Rename folder', folder.name)?.trim()
    if (!nextName || nextName === folder.name) return

    setError(null)
    const res = await fetch(`/api/folders/${folder.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: nextName }),
    })

    const data = await res.json()
    if (!res.ok) {
      setError(data.error || 'Failed to rename folder')
      return
    }

    setFolders(prev => prev.map(f => (
      f.id === folder.id ? { ...f, name: nextName } : f
    )))
    router.refresh()
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-lg font-semibold text-gray-900">
          Folders
          <span className="ml-2 text-sm font-normal text-gray-400">
            ({folders.length})
          </span>
        </h2>
        <button
          onClick={() => setShowForm(!showForm)}
          className="bg-blue-600 text-white px-4 py-2 rounded-md text-sm
                     font-medium hover:bg-blue-700 transition-colors"
        >
          + New folder
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={createFolder}
          className="bg-white border rounded-lg p-4 mb-4"
        >
          {error && (
            <p className="text-red-600 text-sm mb-3">{error}</p>
          )}
          <div className="flex gap-2">
            <input
              type="text"
              value={newName}
              onChange={e => setNewName(e.target.value)}
              placeholder="Folder name"
              autoFocus
              className="flex-1 border border-gray-300 rounded px-3 py-2
                         text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="submit"
              disabled={creating || !newName.trim()}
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
                setNewName('')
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

      {folders.length === 0 ? (
        <div className="bg-white border rounded-lg p-12 text-center">
          <div className="text-4xl mb-3">📁</div>
          <p className="text-gray-500 text-sm">
            No folders yet. Create one to get started.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {folders.map(folder => (
            <div
              key={folder.id}
              onClick={() => router.push(`/dashboard?folder=${folder.id}`)}
              className="bg-white border rounded-lg px-4 py-3
                         flex items-center justify-between
                         hover:border-blue-300 transition-colors cursor-pointer
                         focus-within:ring-2 focus-within:ring-blue-200
                         data-[active=true]:border-blue-400 data-[active=true]:bg-blue-50"
              data-active={activeFolderId === folder.id}
            >
              <div className="flex items-center gap-3">
                <span className="text-xl">📁</span>
                <div>
                  <p className="text-sm font-medium text-gray-900">
                    {folder.name}
                  </p>
                  <p className="text-xs text-gray-400">
                    {folder.visibility} ·{' '}
                    {new Date(folder.created_at).toLocaleDateString()}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    renameFolder(folder)
                  }}
                  className="text-gray-300 hover:text-blue-500 transition-colors text-sm"
                  title="Rename folder"
                >
                  ✎
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    deleteFolder(folder.id)
                  }}
                  className="text-gray-300 hover:text-red-500
                             transition-colors text-sm"
                  title="Delete folder"
                >
                  ✕
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}