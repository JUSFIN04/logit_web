'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import ShareButton from '@/components/documents/ShareButton'
import { contextFeedHref } from '@/lib/discussions'

type Folder = {
  id: string
  name: string
  owner_id: string
  parent_id: string | null
  visibility: string
  created_at: string
}

type DocumentFeedItem = {
  id: string
  title: string
  description: string | null
  visibility: string
  created_at: string
}

export default function DashboardFolderBrowser({
  initialFolders,
  activeFolderId,
  shareableFolderIds,
}: {
  initialFolders: Folder[]
  activeFolderId?: string
  shareableFolderIds: string[]
}) {
  const [folders, setFolders] = useState<Folder[]>(initialFolders)
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(
    activeFolderId ?? initialFolders[0]?.id ?? null,
  )
  const [newName, setNewName] = useState('')
  const [creating, setCreating] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [feedItems, setFeedItems] = useState<DocumentFeedItem[]>([])
  const [loadingFeed, setLoadingFeed] = useState(false)
  const router = useRouter()

  const activeFolder = folders.find((folder) => folder.id === selectedFolderId) ?? folders[0] ?? null

  useEffect(() => {
    if (!activeFolder?.id) return

    let cancelled = false

    async function loadFolderFeed() {
      setLoadingFeed(true)
      const res = await fetch(`/api/documents?folder_id=${encodeURIComponent(activeFolder.id)}`, {
        method: 'GET',
      })

      if (!res.ok) {
        if (!cancelled) {
          setFeedItems([])
          setLoadingFeed(false)
        }
        return
      }

      const data = await res.json()
      if (!cancelled) {
        setFeedItems(Array.isArray(data) ? data as DocumentFeedItem[] : [])
        setLoadingFeed(false)
      }
    }

    void loadFolderFeed()

    return () => {
      cancelled = true
    }
  }, [activeFolder?.id])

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
        visibility: 'private',
      }),
    })

    const data = await res.json()
    if (!res.ok) {
      setError(data.error || 'Failed to create folder')
      setCreating(false)
      return
    }

    const listRes = await fetch('/api/folders', { method: 'GET' })
    if (listRes.ok) {
      const latestFolders = await listRes.json()
      setFolders(latestFolders)
      if (!selectedFolderId && latestFolders.length > 0) {
        setSelectedFolderId(latestFolders[0].id)
      }
    }

    setNewName('')
    setShowForm(false)
    setCreating(false)
    router.refresh()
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

    setFolders((prev) => prev.map((item) => (
      item.id === folder.id ? { ...item, name: nextName } : item
    )))
    router.refresh()
  }

  function deleteFolder(id: string) {
    setFolders((prev) => prev.filter((folder) => folder.id !== id))
    if (selectedFolderId === id) {
      const next = folders.find((folder) => folder.id !== id)
      setSelectedFolderId(next?.id ?? null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-gray-900">
          Folders
          <span className="ml-2 text-sm font-normal text-gray-400">
            ({folders.length})
          </span>
        </h2>
        <button
          onClick={() => setShowForm(!showForm)}
          className="bg-blue-600 text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-blue-700 transition-colors"
        >
          + New folder
        </button>
      </div>

      {showForm && (
        <form onSubmit={createFolder} className="bg-white border rounded-lg p-4">
          {error && <p className="text-red-600 text-sm mb-3">{error}</p>}
          <div className="flex gap-2">
            <input
              type="text"
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              placeholder="Folder name"
              autoFocus
              className="flex-1 border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="submit"
              disabled={creating || !newName.trim()}
              className="bg-blue-600 text-white px-4 py-2 rounded text-sm font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors"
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
              className="text-gray-500 hover:text-gray-700 px-3 py-2 text-sm transition-colors"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {error && !showForm && <p className="text-red-600 text-sm">{error}</p>}

      {folders.length === 0 ? (
        <div className="bg-white border rounded-lg p-12 text-center">
          <div className="text-4xl mb-3">📁</div>
          <p className="text-gray-500 text-sm">
            No folders yet. Create one to get started.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(280px,0.9fr)] xl:items-start">
          <div className="bg-white border rounded-xl p-5 sticky top-6 max-h-[calc(100vh-4rem)] overflow-y-auto">
            {activeFolder && (
              <>
                <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">
                  Folder feed
                </p>
                <h3 className="text-2xl font-bold text-gray-900 wrap-break-word">
                  {activeFolder.name}
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 mt-4 mb-4">
                  <div className="rounded-lg bg-gray-50 px-3 py-2">
                    <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Visibility</p>
                    <p className="text-sm text-gray-700 mt-1">{activeFolder.visibility}</p>
                  </div>
                  <div className="rounded-lg bg-gray-50 px-3 py-2">
                    <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Created</p>
                    <p className="text-sm text-gray-700 mt-1">{new Date(activeFolder.created_at).toLocaleDateString()}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 mb-5">
                  {shareableFolderIds.includes(activeFolder.id) && (
                    <ShareButton entityTable="folders" entityId={activeFolder.id} />
                  )}
                  <Link
                    href={`/dashboard?folder=${activeFolder.id}`}
                    className="px-4 py-2 rounded-lg text-sm font-medium text-blue-700 hover:text-blue-900 hover:underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 transition-colors"
                  >
                    View folder documents
                  </Link>
                  <button
                    type="button"
                    onClick={() => renameFolder(activeFolder)}
                    className="px-3 py-2 rounded-lg text-sm text-gray-600 hover:text-gray-900 hover:bg-gray-100 transition-colors"
                  >
                    Rename
                  </button>
                  <Link href={contextFeedHref('folders', activeFolder.id)} className="text-sm text-blue-700">Posts and discussions</Link>
                </div>

                <div className="pt-4 border-t border-gray-100 space-y-2">
                  {loadingFeed ? (
                    <p className="text-sm text-gray-400">Loading feed...</p>
                  ) : feedItems.length === 0 ? (
                    <p className="text-sm text-gray-400">No documents in this folder yet.</p>
                  ) : (
                    feedItems.map((item) => (
                      <Link
                        key={item.id}
                        href={`/documents/${item.id}`}
                        className="block border border-gray-200 rounded-lg px-3 py-2 hover:border-blue-300 hover:bg-blue-50 transition-colors"
                      >
                        <p className="text-sm font-medium text-gray-900 truncate">{item.title}</p>
                        <p className="text-xs text-gray-400 mt-1">
                          {item.visibility} · {new Date(item.created_at).toLocaleDateString()}
                        </p>
                        {item.description && (
                          <p className="text-xs text-gray-500 mt-1.5 line-clamp-2">{item.description}</p>
                        )}
                      </Link>
                    ))
                  )}
                </div>
              </>
            )}
          </div>

          <div className="bg-white border rounded-xl p-3 space-y-2">
            {folders.map((folder) => (
              <div
                key={folder.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedFolderId(folder.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setSelectedFolderId(folder.id)
                  }
                }}
                className={`border rounded-lg px-4 py-3 cursor-pointer transition-colors ${activeFolder?.id === folder.id ? 'border-blue-400 bg-blue-50' : 'border-gray-200 hover:border-blue-300'}`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">
                      {folder.name}
                    </p>
                    <p className="text-xs text-gray-400 mt-1">
                      {folder.visibility} · {new Date(folder.created_at).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-3" onClick={(event) => event.stopPropagation()}>
                    {shareableFolderIds.includes(folder.id) && (
                      <ShareButton entityTable="folders" entityId={folder.id} />
                    )}
                    <button
                      type="button"
                      onClick={() => renameFolder(folder)}
                      className="text-gray-300 hover:text-blue-500 transition-colors text-sm"
                      title="Rename folder"
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteFolder(folder.id)}
                      className="text-gray-300 hover:text-red-500 transition-colors text-sm"
                      title="Delete folder"
                    >
                      ✕
                    </button>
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