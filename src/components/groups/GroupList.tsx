'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

type Group = {
  id: string
  name: string
  slug: string
  description: string | null
  visibility: string
  join_policy: string
  created_at: string
}

export default function GroupList({
  initialGroups,
}: {
  initialGroups: Group[]
}) {
  const [groups,   setGroups]   = useState<Group[]>(initialGroups)
  const [showForm, setShowForm] = useState(false)
  const [creating, setCreating] = useState(false)
  const [error,    setError]    = useState<string | null>(null)
  const [form, setForm] = useState({
    name:        '',
    slug:        '',
    description: '',
    visibility:  'public',
    join_policy: 'open',
  })
  const router = useRouter()

  function handleNameChange(name: string) {
    setForm(prev => ({
      ...prev,
      name,
      // auto-generate slug from name
      slug: name.toLowerCase()
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
        .slice(0, 50),
    }))
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    setCreating(true)
    setError(null)

    const res = await fetch('/api/groups', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    })

    const data = await res.json()

    if (!res.ok) {
      setError(data.error || 'Failed to create group')
      setCreating(false)
      return
    }

    setGroups(prev => [data, ...prev])
    setShowForm(false)
    setForm({
      name: '', slug: '', description: '',
      visibility: 'public', join_policy: 'open',
    })
    setCreating(false)
    router.refresh()
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold text-gray-900">
          Groups
          <span className="ml-2 text-sm font-normal text-gray-400">
            ({groups.length})
          </span>
        </h2>
        <button
          onClick={() => setShowForm(!showForm)}
          className="bg-blue-600 text-white px-4 py-2 rounded-md
                     text-sm font-medium hover:bg-blue-700 transition-colors"
        >
          + New group
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="bg-white border rounded-lg p-4 mb-4 space-y-3"
        >
          {error && (
            <p className="text-red-600 text-sm">{error}</p>
          )}

          <div>
            <label className="block text-xs font-medium
                              text-gray-600 mb-1">
              Name
            </label>
            <input
              type="text"
              value={form.name}
              onChange={e => handleNameChange(e.target.value)}
              placeholder="My Group"
              required
              autoFocus
              className="w-full border border-gray-300 rounded px-3
                         py-2 text-sm focus:outline-none
                         focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium
                              text-gray-600 mb-1">
              Slug
            </label>
            <div className="flex items-center border border-gray-300
                            rounded overflow-hidden
                            focus-within:ring-2 focus-within:ring-blue-500">
              <span className="px-3 py-2 text-sm text-gray-400
                               bg-gray-50 border-r border-gray-300">
                agora/
              </span>
              <input
                type="text"
                value={form.slug}
                onChange={e => setForm(p => ({
                  ...p,
                  slug: e.target.value.toLowerCase()
                    .replace(/[^a-z0-9-]/g, '')
                }))}
                placeholder="my-group"
                required
                className="flex-1 px-3 py-2 text-sm
                           focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium
                              text-gray-600 mb-1">
              Description
            </label>
            <input
              type="text"
              value={form.description}
              onChange={e => setForm(p => ({
                ...p, description: e.target.value
              }))}
              placeholder="What is this group about?"
              className="w-full border border-gray-300 rounded px-3
                         py-2 text-sm focus:outline-none
                         focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium
                                text-gray-600 mb-1">
                Visibility
              </label>
              <select
                value={form.visibility}
                onChange={e => setForm(p => ({
                  ...p, visibility: e.target.value
                }))}
                className="w-full border border-gray-300 rounded
                           px-3 py-2 text-sm focus:outline-none
                           focus:ring-2 focus:ring-blue-500"
              >
                <option value="public">Public</option>
                <option value="unlisted">Unlisted</option>
                <option value="private">Private</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium
                                text-gray-600 mb-1">
                Join policy
              </label>
              <select
                value={form.join_policy}
                onChange={e => setForm(p => ({
                  ...p, join_policy: e.target.value
                }))}
                className="w-full border border-gray-300 rounded
                           px-3 py-2 text-sm focus:outline-none
                           focus:ring-2 focus:ring-blue-500"
              >
                <option value="open">Open</option>
                <option value="request">Request to join</option>
                <option value="invite_only">Invite only</option>
              </select>
            </div>
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="submit"
              disabled={creating || !form.name.trim() || !form.slug.trim()}
              className="bg-blue-600 text-white px-4 py-2 rounded
                         text-sm font-medium hover:bg-blue-700
                         disabled:opacity-50 transition-colors"
            >
              {creating ? 'Creating...' : 'Create group'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowForm(false)
                setError(null)
              }}
              className="text-gray-500 hover:text-gray-700 px-3
                         py-2 text-sm transition-colors"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {groups.length === 0 ? (
        <div className="bg-white border rounded-lg p-12 text-center">
          <div className="text-4xl mb-3">👥</div>
          <p className="text-gray-500 text-sm">
            No groups yet. Create one to get started.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {groups.map(group => (
            <div
              key={group.id}
              className="bg-white border rounded-lg px-4 py-3
                         flex items-center justify-between
                         hover:border-blue-300 transition-colors
                         cursor-pointer"
              onClick={() => router.push(`/groups/${group.slug}`)}
            >
              <div className="flex items-center gap-3">
                <span className="text-xl">👥</span>
                <div>
                  <p className="text-sm font-medium text-gray-900">
                    {group.name}
                  </p>
                  <p className="text-xs text-gray-400">
                    {group.slug} · {group.visibility} · {group.join_policy}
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