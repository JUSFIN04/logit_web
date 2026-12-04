'use client'

import { useState } from 'react'
import Link from 'next/link'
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

type GroupEvent = {
  id: string
  event_kind: string
  entity_kind: string
  entity_id: string
  actor_id: string
  created_at: string
  payload: Record<string, unknown>
  profiles: {
    id: string
    username: string
    display_name: string | null
    avatar_url: string | null
  } | null
}

export default function DashboardGroupBrowser({
  initialGroups,
  initialEvents,
}: {
  initialGroups: Group[]
  initialEvents: GroupEvent[]
}) {
  const [groups, setGroups] = useState<Group[]>(initialGroups)
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(initialGroups[0]?.id ?? null)
  const [showForm, setShowForm] = useState(false)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState({
    name: '',
    slug: '',
    description: '',
    visibility: 'public',
    join_policy: 'open',
  })
  const router = useRouter()

  const activeGroup = groups.find((group) => group.id === selectedGroupId) ?? groups[0] ?? null
  const activeGroupFeed = activeGroup
    ? initialEvents.filter((event) => event.entity_id === activeGroup.id)
    : []

  function timeAgo(dateString: string) {
    const diff = Date.now() - new Date(dateString).getTime()
    const minutes = Math.floor(diff / 60000)
    const hours = Math.floor(diff / 3600000)
    const days = Math.floor(diff / 86400000)

    if (minutes < 1) return 'just now'
    if (minutes < 60) return `${minutes}m ago`
    if (hours < 24) return `${hours}h ago`
    return `${days}d ago`
  }

  function eventSummary(event: GroupEvent) {
    const actor = event.profiles?.display_name || event.profiles?.username || 'Someone'

    switch (event.event_kind) {
      case 'created':
        return `${actor} created this group`
      case 'reaction_added':
        return `${actor} reacted in this group`
      case 'follow_added':
        return `${actor} followed this group`
      case 'comment_added':
        return `${actor} commented in this group`
      default:
        return `${actor} updated this group`
    }
  }

  function handleNameChange(name: string) {
    setForm((previous) => ({
      ...previous,
      name,
      slug: name
        .toLowerCase()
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

    setGroups((previous) => [data, ...previous])
    setSelectedGroupId(data.id)
    setShowForm(false)
    setForm({
      name: '',
      slug: '',
      description: '',
      visibility: 'public',
      join_policy: 'open',
    })
    setCreating(false)
    router.refresh()
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-gray-900">
          Groups
          <span className="ml-2 text-sm font-normal text-gray-400">
            ({groups.length})
          </span>
        </h2>
        <button
          onClick={() => setShowForm(!showForm)}
          className="bg-blue-600 text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-blue-700 transition-colors"
        >
          + New group
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleCreate} className="bg-white border rounded-lg p-4 space-y-3">
          {error && <p className="text-red-600 text-sm">{error}</p>}

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Name
            </label>
            <input
              type="text"
              value={form.name}
              onChange={(event) => handleNameChange(event.target.value)}
              placeholder="My Group"
              required
              autoFocus
              className="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Slug
            </label>
            <div className="flex items-center border border-gray-300 rounded overflow-hidden focus-within:ring-2 focus-within:ring-blue-500">
              <span className="px-3 py-2 text-sm text-gray-400 bg-gray-50 border-r border-gray-300">
                logit/
              </span>
              <input
                type="text"
                value={form.slug}
                onChange={(event) => setForm((previous) => ({
                  ...previous,
                  slug: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''),
                }))}
                placeholder="my-group"
                required
                className="flex-1 px-3 py-2 text-sm focus:outline-none"
              />
            </div>
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="submit"
              disabled={creating || !form.name.trim() || !form.slug.trim()}
              className="bg-blue-600 text-white px-4 py-2 rounded text-sm font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {creating ? 'Creating...' : 'Create group'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowForm(false)
                setError(null)
              }}
              className="text-gray-500 hover:text-gray-700 px-3 py-2 text-sm transition-colors"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {groups.length === 0 ? (
        <div className="bg-white border rounded-lg p-12 text-center">
          <div className="text-4xl mb-3">👥</div>
          <p className="text-gray-500 text-sm">No groups yet. Create one to get started.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(280px,0.9fr)] xl:items-start">
          <div className="bg-white border rounded-xl p-5 sticky top-6 max-h-[calc(100vh-4rem)] overflow-y-auto">
            {activeGroup && (
              <>
                <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">
                  Group feed
                </p>
                <h3 className="text-2xl font-bold text-gray-900 wrap-break-word">
                  {activeGroup.name}
                </h3>
                {activeGroup.description && (
                  <p className="text-sm text-gray-500 mt-2">
                    {activeGroup.description}
                  </p>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 mt-4">
                  <div className="rounded-lg bg-gray-50 px-3 py-2">
                    <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Visibility</p>
                    <p className="text-sm text-gray-700 mt-1">{activeGroup.visibility}</p>
                  </div>
                  <div className="rounded-lg bg-gray-50 px-3 py-2">
                    <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Join policy</p>
                    <p className="text-sm text-gray-700 mt-1">{activeGroup.join_policy}</p>
                  </div>
                </div>

                <div className="mt-5 mb-5 flex items-center gap-2">
                  <Link
                    href={`/groups/${activeGroup.slug}`}
                    className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors"
                  >
                    Open group
                  </Link>
                </div>

                <div className="pt-4 border-t border-gray-100 space-y-2">
                  {activeGroupFeed.length === 0 ? (
                    <p className="text-sm text-gray-400">No recent activity for this group.</p>
                  ) : (
                    activeGroupFeed.map((event) => (
                      <div key={event.id} className="border border-gray-200 rounded-lg px-3 py-2">
                        <p className="text-sm text-gray-800">{eventSummary(event)}</p>
                        {typeof event.payload?.preview === 'string' && (
                          <p className="text-xs text-gray-500 mt-1 line-clamp-2">{event.payload.preview}</p>
                        )}
                        <p className="text-xs text-gray-400 mt-1">{timeAgo(event.created_at)}</p>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </div>

          <div className="bg-white border rounded-xl p-3 space-y-2">
            {groups.map((group) => (
              <div
                key={group.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedGroupId(group.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setSelectedGroupId(group.id)
                  }
                }}
                className={`border rounded-lg px-4 py-3 cursor-pointer transition-colors ${activeGroup?.id === group.id ? 'border-blue-400 bg-blue-50' : 'border-gray-200 hover:border-blue-300'}`}
              >
                <p className="text-sm font-medium text-gray-900 truncate">{group.name}</p>
                <p className="text-xs text-gray-400 mt-1">
                  {group.slug} · {group.visibility} · {group.join_policy}
                </p>
                {group.description && (
                  <p className="text-xs text-gray-500 mt-2 line-clamp-2">
                    {group.description}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}