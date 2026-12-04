'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

type Template = {
  id:          string
  title:       string
  description: string | null
  category:    string
  is_platform: boolean
  fork_count:  number
  profiles:    { username: string; display_name: string | null }
}

const CATEGORY_ICONS: Record<string, string> = {
  review:    '⭐',
  reference: '📖',
  standard:  '📋',
  survey:    '📊',
  journal:   '📝',
  planning:  '🗓',
  custom:    '✨',
}

const CATEGORIES = ['all','review','reference','standard','survey','journal','planning']

export default function TemplateGallery({
  templates,
  currentUserId,
}: {
  templates:     Template[]
  currentUserId: string
}) {
  const [filter,   setFilter]   = useState('all')
  const [forking,  setForking]  = useState<string | null>(null)
  const [error,    setError]    = useState<string | null>(null)
  const router = useRouter()

  const filtered = filter === 'all'
    ? templates
    : templates.filter(t => t.category === filter)

  async function handleFork(templateId: string) {
    setForking(templateId)
    setError(null)

    const res = await fetch('/api/templates/fork', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ template_id: templateId }),
    })

    const data = await res.json()

    if (!res.ok) {
      setError(data.error || 'Failed to use template')
      setForking(null)
      return
    }

    router.push(`/documents/${data.document_id}`)
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-bold text-gray-900">Template Gallery</h2>
          <p className="text-sm text-gray-500 mt-0.5">
            Start from a pre-built structure. Your copy is editable.
          </p>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700
                        px-4 py-3 rounded-lg mb-4 text-sm">
          {error}
        </div>
      )}

      {/* category filter */}
      <div className="flex gap-2 flex-wrap mb-6">
        {CATEGORIES.map(cat => (
          <button
            key={cat}
            onClick={() => setFilter(cat)}
            className={`
              px-3 py-1.5 rounded-full text-sm font-medium
              border transition-colors capitalize
              ${filter === cat
                ? 'bg-gray-900 text-white border-gray-900'
                : 'bg-white text-gray-600 border-gray-200 hover:border-gray-400'}
            `}
          >
            {cat !== 'all' && CATEGORY_ICONS[cat] + ' '}
            {cat}
          </button>
        ))}
      </div>

      {/* template grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.map(tmpl => (
          <div
            key={tmpl.id}
            className="bg-white border rounded-xl p-5 flex flex-col
                       hover:border-blue-300 hover:shadow-sm transition-all"
          >
            <div className="flex items-start gap-3 mb-3">
              <span className="text-2xl">
                {CATEGORY_ICONS[tmpl.category] ?? '✨'}
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-gray-900 truncate">
                    {tmpl.title}
                  </h3>
                  {tmpl.is_platform && (
                    <span className="text-xs bg-blue-50 text-blue-700
                                     border border-blue-200 px-1.5 py-0.5
                                     rounded-full shrink-0">
                      official
                    </span>
                  )}
                </div>
                {tmpl.description && (
                  <p className="text-xs text-gray-500 mt-0.5 line-clamp-2">
                    {tmpl.description}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between mt-auto pt-3
                            border-t">
              <div className="flex items-center gap-3 text-xs text-gray-400">
                <span className="capitalize">{tmpl.category}</span>
                {tmpl.fork_count > 0 && (
                  <span>↗ {tmpl.fork_count} uses</span>
                )}
              </div>
              <button
                onClick={() => handleFork(tmpl.id)}
                disabled={forking === tmpl.id}
                className="bg-blue-600 text-white px-4 py-1.5 rounded-lg
                           text-xs font-medium hover:bg-blue-700
                           disabled:opacity-50 transition-colors"
              >
                {forking === tmpl.id ? 'Creating...' : 'Use template'}
              </button>
            </div>
          </div>
        ))}

        {filtered.length === 0 && (
          <div className="col-span-2 bg-white border rounded-xl
                          p-12 text-center">
            <p className="text-gray-400 text-sm">
              No templates in this category yet.
            </p>
          </div>
        )}
      </div>
    </div>
  )
}