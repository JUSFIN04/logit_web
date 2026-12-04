'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import TagBadge, { SCOPE_META } from './TagBadge'

export type SelectedTag = {
  id:       string
  code:     string
  label:    string
  category: string
  color:    string | null
  scope:    string
}

type Result = {
  entity_id:   string
  entity_kind: string
  title:       string
  body:        string | null
  visibility:  string
  updated_at:  string
  matched:     number
  tags:        { tag_id: string; code: string; label: string; category: string; color: string | null; scope: string }[]
}

const KIND_ICON: Record<string, string> = {
  document: '📄', folder: '📁', group: '👥', calendar: '📅', profile: '👤', tag: '🏷',
}

function hrefFor(r: Result) {
  switch (r.entity_kind) {
    case 'document': return `/documents/${r.entity_id}`
    case 'tag':      return `/tags/${r.entity_id}`
    default:         return null
  }
}

export default function TagSearch({
  initialTags,
  initialMatch,
  initialChildren,
  initialQuery,
}: {
  initialTags:     SelectedTag[]
  initialMatch:    'all' | 'any'
  initialChildren: boolean
  initialQuery:    string
}) {
  const supabase = createClient()
  const router = useRouter()
  const [selected, setSelected] = useState(initialTags)
  const [match,    setMatch]    = useState(initialMatch)
  const [children, setChildren] = useState(initialChildren)
  const [query,    setQuery]    = useState(initialQuery)
  const [tagQuery, setTagQuery] = useState('')
  const [options,  setOptions]  = useState<SelectedTag[]>([])
  const [results,  setResults]  = useState<Result[]>([])
  const [loading,  setLoading]  = useState(false)
  const [error,    setError]    = useState<string | null>(null)

  // tag suggestions
  useEffect(() => {
    const q = tagQuery.trim()
    if (!q) { setOptions([]); return }
    const timer = setTimeout(async () => {
      const { data } = await supabase.rpc('search_tags', { p_query: q, p_limit: 8 })
      setOptions(((data ?? []) as SelectedTag[]).filter(t => !selected.some(s => s.id === t.id)))
    }, 200)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tagQuery, selected])

  // results + URL sync
  useEffect(() => {
    const params = new URLSearchParams()
    if (selected.length) params.set('tags', selected.map(t => t.id).join(','))
    if (match === 'any') params.set('match', 'any')
    if (!children) params.set('children', '0')
    if (query.trim()) params.set('q', query.trim())
    router.replace(`/tags/search${params.size ? `?${params}` : ''}`, { scroll: false })

    if (!selected.length) { setResults([]); return }
    const timer = setTimeout(async () => {
      setLoading(true)
      setError(null)
      const { data, error } = await supabase.rpc('search_by_tags', {
        p_tag_ids:          selected.map(t => t.id),
        p_match:            match,
        p_include_children: children,
        p_query:            query.trim() || null,
        p_limit:            50,
      })
      setLoading(false)
      if (error) return setError(error.message)
      setResults((data ?? []) as Result[])
    }, 250)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, match, children, query])

  function addTag(tag: SelectedTag) {
    setSelected(prev => [...prev, tag])
    setTagQuery('')
    setOptions([])
  }

  const selectedIds = new Set(selected.map(t => t.id))

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Search by tag</h1>
          <p className="text-sm text-gray-500">Combine tags to find documents, groups and more.</p>
        </div>
        <Link href="/tags/studio" className="text-sm text-blue-600 hover:underline shrink-0">
          Tag Studio →
        </Link>
      </div>

      <div className="bg-white border rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {selected.map(tag => (
            <TagBadge key={tag.id} tag={tag}
              onRemove={() => setSelected(prev => prev.filter(t => t.id !== tag.id))} />
          ))}
          <div className="relative">
            <input
              value={tagQuery}
              onChange={e => setTagQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && options[0]) { e.preventDefault(); addTag(options[0]) }
                if (e.key === 'Backspace' && !tagQuery && selected.length) {
                  setSelected(prev => prev.slice(0, -1))
                }
              }}
              placeholder={selected.length ? 'Add tag…' : 'Type a tag…'}
              autoFocus
              className="text-sm border-0 focus:outline-none px-1 py-1 w-40"
            />
            {options.length > 0 && (
              <div className="absolute top-full left-0 mt-1 w-64 bg-white border rounded-xl shadow-lg z-50 overflow-hidden">
                {options.map(tag => (
                  <button key={tag.id} type="button" onMouseDown={() => addTag(tag)}
                    className="w-full text-left px-3 py-2 hover:bg-gray-50 border-b last:border-0 text-sm flex items-center gap-2">
                    {SCOPE_META[tag.scope]?.icon && <span>{SCOPE_META[tag.scope].icon}</span>}
                    <span className="font-medium text-gray-900">{tag.label}</span>
                    <span className="text-xs text-gray-400">{tag.category}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t pt-3">
          <div className="inline-flex rounded-lg border overflow-hidden text-xs">
            {(['all', 'any'] as const).map(m => (
              <button key={m} type="button" onClick={() => setMatch(m)}
                className={`px-3 py-1.5 ${match === m ? 'bg-gray-900 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}>
                {m === 'all' ? 'Match all' : 'Match any'}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-xs text-gray-600">
            <input type="checkbox" checked={children} onChange={e => setChildren(e.target.checked)} />
            Include sub-tags
          </label>
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Also contains text…"
            className="ml-auto border border-gray-300 rounded-lg px-3 py-1.5 text-sm w-56
                       focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      {!selected.length ? (
        <p className="text-sm text-gray-400 text-center py-10">Pick one or more tags to start.</p>
      ) : loading && !results.length ? (
        <p className="text-sm text-gray-400 text-center py-10">Searching…</p>
      ) : !results.length ? (
        <p className="text-sm text-gray-400 text-center py-10">Nothing matches these tags.</p>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-gray-400">{results.length} result{results.length === 1 ? '' : 's'}</p>
          {results.map(r => {
            const href = hrefFor(r)
            const body = (
              <>
                <div className="flex items-center gap-2">
                  <span>{KIND_ICON[r.entity_kind] ?? '•'}</span>
                  <p className="text-sm font-medium text-gray-900 truncate">{r.title}</p>
                  <span className="ml-auto text-xs text-gray-400 shrink-0">
                    {new Date(r.updated_at).toLocaleDateString()}
                  </span>
                </div>
                {r.body && <p className="text-xs text-gray-500 line-clamp-2 mt-1">{r.body}</p>}
                {r.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-2">
                    {r.tags.map(t => (
                      <span key={t.tag_id} className={selectedIds.has(t.tag_id) ? '' : 'opacity-60'}>
                        <TagBadge tag={t} size="xs" />
                      </span>
                    ))}
                  </div>
                )}
              </>
            )
            return href ? (
              <Link key={r.entity_id} href={href}
                className="block bg-white border rounded-xl p-4 hover:border-blue-300 transition-colors">
                {body}
              </Link>
            ) : (
              <div key={r.entity_id} className="bg-white border rounded-xl p-4">{body}</div>
            )
          })}
        </div>
      )}
    </div>
  )
}
