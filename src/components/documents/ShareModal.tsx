'use client'

import { useState } from 'react'

type Collaborator = {
  profile_id: string
  username: string
  display_name: string | null
  role: string
  expires_at: string | null
}

export default function ShareModal({
  entityTable,
  entityId,
  onClose,
}: {
  entityTable: 'folders' | 'documents'
  entityId: string
  onClose: () => void
}) {
  const [username, setUsername] = useState('')
  const [role, setRole] = useState<'viewer' | 'editor'>('viewer')
  const [sharing, setSharing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [collaborators, setCollaborators] = useState<Collaborator[]>([])
  const [loadingCollaborators, setLoadingCollaborators] = useState(false)

  async function loadCollaborators() {
    setLoadingCollaborators(true)
    const res = await fetch(
      `/api/collaborators?table=${entityTable}&id=${entityId}`
    )
    if (res.ok) {
      const data = await res.json()
      setCollaborators(data)
    }
    setLoadingCollaborators(false)
  }

  useState(() => {
    loadCollaborators()
  })

  async function handleShare(e: React.FormEvent) {
    e.preventDefault()
    if (!username.trim()) return

    setSharing(true)
    setError(null)
    setSuccess(null)

    const res = await fetch('/api/share', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entity_table: entityTable,
        entity_id: entityId,
        username: username.trim(),
        role,
      }),
    })

    const data = await res.json()

    if (!res.ok) {
      setError(data.error)
      setSharing(false)
      return
    }

    setSuccess(`Shared with @${data.shared_with} as ${data.role}`)
    setUsername('')
    setSharing(false)
    loadCollaborators()
  }

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50
                    flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md">
        <div className="p-6 border-b flex items-center justify-between">
          <h2 className="text-lg font-semibold text-gray-900">
            Share
          </h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-xl
                       leading-none transition-colors"
          >
            ✕
          </button>
        </div>

        <div className="p-6">
          <form onSubmit={handleShare} className="space-y-3 mb-6">
            {error && (
              <div className="bg-red-50 border border-red-200
                              text-red-700 px-3 py-2 rounded text-sm">
                {error}
              </div>
            )}
            {success && (
              <div className="bg-green-50 border border-green-200
                              text-green-700 px-3 py-2 rounded text-sm">
                ✓ {success}
              </div>
            )}

            <div>
              <label className="block text-sm font-medium
                                text-gray-700 mb-1">
                Username
              </label>
              <input
                type="text"
                value={username}
                onChange={e => setUsername(e.target.value)}
                placeholder="their_username"
                className="w-full border border-gray-300 rounded px-3
                           py-2 text-sm focus:outline-none
                           focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium
                                text-gray-700 mb-1">
                Role
              </label>
              <select
                value={role}
                onChange={e =>
                  setRole(e.target.value as 'viewer' | 'editor')
                }
                className="w-full border border-gray-300 rounded px-3
                           py-2 text-sm focus:outline-none
                           focus:ring-2 focus:ring-blue-500"
              >
                <option value="viewer">
                  Viewer — can read only
                </option>
                <option value="editor">
                  Editor — can read and write
                </option>
              </select>
            </div>

            <button
              type="submit"
              disabled={sharing || !username.trim()}
              className="w-full bg-blue-600 text-white py-2 px-4
                         rounded text-sm font-medium hover:bg-blue-700
                         disabled:opacity-50 transition-colors"
            >
              {sharing ? 'Sharing...' : 'Share'}
            </button>
          </form>

          {collaborators.length > 0 && (
            <div>
              <h3 className="text-sm font-medium text-gray-700 mb-3">
                Shared with
              </h3>
              <div className="space-y-2">
                {collaborators.map(c => (
                  <div
                    key={c.profile_id}
                    className="flex items-center justify-between
                               py-2 border-b last:border-0"
                  >
                    <div>
                      <p className="text-sm font-medium text-gray-900">
                        @{c.username}
                      </p>
                      {c.display_name && (
                        <p className="text-xs text-gray-400">
                          {c.display_name}
                        </p>
                      )}
                    </div>
                    <span className="text-xs bg-gray-100 text-gray-600
                                     px-2 py-1 rounded">
                      {c.role}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {loadingCollaborators && (
            <p className="text-sm text-gray-400 text-center">
              Loading...
            </p>
          )}
        </div>
      </div>
    </div>
  )
}