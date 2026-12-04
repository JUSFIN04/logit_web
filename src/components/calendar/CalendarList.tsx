'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import ShareButton from '@/components/documents/ShareButton'
import Link from 'next/link'
import { contextFeedHref } from '@/lib/discussions'

type Calendar = {
  id:          string
  owner_id:    string
  name:        string
  description: string | null
  visibility:  string
  color:       string | null
  created_at:  string
}

const PRESET_COLORS = [
  '#3b82f6', // blue
  '#10b981', // green
  '#f59e0b', // amber
  '#ef4444', // red
  '#8b5cf6', // purple
  '#ec4899', // pink
  '#06b6d4', // cyan
  '#f97316', // orange
]

export default function CalendarList({
  initialCalendars,
  shareableCalendarIds,
}: {
  initialCalendars: Calendar[]
  shareableCalendarIds: string[]
}) {
  const [calendars, setCalendars] = useState<Calendar[]>(initialCalendars)
  const [showForm,  setShowForm]  = useState(false)
  const [creating,  setCreating]  = useState(false)
  const [error,     setError]     = useState<string | null>(null)
  const [form, setForm] = useState({
    name:       '',
    description:'',
    visibility: 'private',
    color:      '#3b82f6',
  })
  const router = useRouter()

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    setCreating(true)
    setError(null)

    const res = await fetch('/api/calendars', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(form),
    })

    const data = await res.json()

    if (!res.ok) {
      setError(data.error || 'Failed to create calendar')
      setCreating(false)
      return
    }

    setCalendars(prev => [data, ...prev])
    setShowForm(false)
    setForm({ name: '', description: '', visibility: 'private', color: '#3b82f6' })
    setCreating(false)
    router.refresh()
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold text-gray-900">
          Calendars
          <span className="ml-2 text-sm font-normal text-gray-400">
            ({calendars.length})
          </span>
        </h2>
        <button
          onClick={() => setShowForm(!showForm)}
          className="bg-blue-600 text-white px-4 py-2 rounded-md
                     text-sm font-medium hover:bg-blue-700 transition-colors"
        >
          + New calendar
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleCreate}
          className="bg-white border rounded-lg p-4 mb-4 space-y-3"
        >
          {error && <p className="text-red-600 text-sm">{error}</p>}

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Name
            </label>
            <input
              type="text"
              value={form.name}
              onChange={e => setForm(p => ({ ...p, name: e.target.value }))}
              placeholder="My Calendar"
              required
              autoFocus
              className="w-full border border-gray-300 rounded px-3 py-2
                         text-sm focus:outline-none focus:ring-2
                         focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Description
            </label>
            <input
              type="text"
              value={form.description}
              onChange={e => setForm(p => ({ ...p, description: e.target.value }))}
              placeholder="Optional description"
              className="w-full border border-gray-300 rounded px-3 py-2
                         text-sm focus:outline-none focus:ring-2
                         focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Color
            </label>
            <div className="flex gap-2 flex-wrap">
              {PRESET_COLORS.map(color => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setForm(p => ({ ...p, color }))}
                  className="w-7 h-7 rounded-full border-2 transition-all"
                  style={{
                    backgroundColor: color,
                    borderColor: form.color === color ? '#1f2937' : 'transparent',
                    transform: form.color === color ? 'scale(1.2)' : 'scale(1)',
                  }}
                />
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Visibility
            </label>
            <select
              value={form.visibility}
              onChange={e => setForm(p => ({ ...p, visibility: e.target.value }))}
              className="w-full border border-gray-300 rounded px-3 py-2
                         text-sm focus:outline-none focus:ring-2
                         focus:ring-blue-500"
            >
              <option value="private">Private</option>
              <option value="unlisted">Unlisted</option>
              <option value="public">Public</option>
            </select>
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="submit"
              disabled={creating || !form.name.trim()}
              className="bg-blue-600 text-white px-4 py-2 rounded text-sm
                         font-medium hover:bg-blue-700 disabled:opacity-50
                         transition-colors"
            >
              {creating ? 'Creating...' : 'Create calendar'}
            </button>
            <button
              type="button"
              onClick={() => { setShowForm(false); setError(null) }}
              className="text-gray-500 hover:text-gray-700 px-3 py-2
                         text-sm transition-colors"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {calendars.length === 0 ? (
        <div className="bg-white border rounded-lg p-12 text-center">
          <div className="text-4xl mb-3">📅</div>
          <p className="text-gray-500 text-sm">
            No calendars yet. Create one to get started.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {calendars.map(cal => (
            <div
              key={cal.id}
              onClick={() => router.push(`/calendar/${cal.id}`)}
              className="bg-white border rounded-lg px-4 py-3
                         flex items-center gap-3 cursor-pointer
                         hover:border-blue-300 transition-colors"
            >
              <div
                className="w-3 h-3 rounded-full shrink-0"
                style={{ backgroundColor: cal.color ?? '#3b82f6' }}
              />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-900 truncate">
                  {cal.name}
                </p>
                {cal.description && (
                  <p className="text-xs text-gray-400 truncate">
                    {cal.description}
                  </p>
                )}
              </div>
              <span className="text-xs text-gray-400 shrink-0">
                {cal.visibility}
              </span>
              <Link href={contextFeedHref('calendars', cal.id)} onClick={event => event.stopPropagation()} className="text-xs text-blue-700">Feed</Link>
              {shareableCalendarIds.includes(cal.id) && (
                <span onClick={event => event.stopPropagation()}>
                  <ShareButton entityTable="calendars" entityId={cal.id} />
                </span>
              )}
              <span className="text-gray-300 text-sm">→</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}