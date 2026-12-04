'use client'

import { useState, useRef, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'

type SearchResult = {
  entity_id:   string
  entity_kind: string
  title:       string
  body:        string | null
  visibility:  string
  rank:        number
}

type TagResult = {
  id:       string
  label:    string
  category: string
  scope:    string
  usage_count: number
}

export default function SearchBar() {
  const [query,   setQuery]   = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  const [tagResults, setTagResults] = useState<TagResult[]>([])
  const [loading, setLoading] = useState(false)
  const [open,    setOpen]    = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const router = useRouter()
  const tagMode = query.trimStart().startsWith('#')

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const val = e.target.value
    setQuery(val)

    if (timerRef.current) clearTimeout(timerRef.current)

    if (val.trimStart().startsWith('#')) {
      const q = val.trim().slice(1)
      setResults([])
      if (!q) { setTagResults([]); setOpen(false); return }
      timerRef.current = setTimeout(async () => {
        setLoading(true)
        const { data } = await createClient().rpc('search_tags', { p_query: q, p_limit: 8 })
        setTagResults((data ?? []) as TagResult[])
        setOpen(true)
        setLoading(false)
      }, 200)
      return
    }
    setTagResults([])

    if (val.trim().length < 2) {
      setResults([])
      setOpen(false)
      return
    }

    timerRef.current = setTimeout(async () => {
      setLoading(true)
      const res = await fetch(
        `/api/search?q=${encodeURIComponent(val.trim())}`
      )
      if (res.ok) {
        const data = await res.json()
        setResults(data)
        setOpen(true)
      }
      setLoading(false)
    }, 300)
  }

  function handleSelect(result: SearchResult) {
    setOpen(false)
    setQuery('')
    setResults([])
    if (result.entity_kind === 'document') {
      router.push(`/documents/${result.entity_id}`)
    } else if (result.entity_kind === 'profile') {
      router.push(`/profiles/${result.entity_id}`)
    } else if (result.entity_kind === 'tag') {
      router.push(`/tags/search?tags=${result.entity_id}`)
    }
  }

  function handleTagSelect(tag: TagResult) {
    setOpen(false)
    setQuery('')
    setTagResults([])
    router.push(`/tags/search?tags=${tag.id}`)
  }

  // close dropdown when clicking outside
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      const target = e.target as HTMLElement
      if (!target.closest('[data-searchbar]')) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  return (
    <div className="relative" data-searchbar>
      <input
        type="text"
        value={query}
        onChange={handleChange}
        onFocus={() => (results.length > 0 || tagResults.length > 0) && setOpen(true)}
        placeholder="Search…  (#tag)"
        className="w-64 border border-gray-200 rounded-lg px-3 py-1.5
                   text-sm focus:outline-none focus:ring-2
                   focus:ring-blue-500 focus:border-transparent
                   bg-gray-50"
      />

      {loading && (
        <div className="absolute right-3 top-1/2 -translate-y-1/2">
          <div className="w-3 h-3 border-2 border-blue-500
                          border-t-transparent rounded-full animate-spin" />
        </div>
      )}

      {open && (
        <div className="absolute top-full left-0 right-0 mt-1
                        bg-white border border-gray-200 rounded-lg
                        shadow-lg z-50 overflow-hidden">
          {tagMode ? (
            tagResults.length === 0 ? (
              <div className="px-4 py-3 text-sm text-gray-400">
                No tags match &ldquo;{query.trim()}&rdquo;
              </div>
            ) : (
              <ul>
                {tagResults.map(tag => (
                  <li key={tag.id}>
                    <button
                      onMouseDown={() => handleTagSelect(tag)}
                      className="w-full text-left px-4 py-2.5 hover:bg-gray-50
                                 border-b last:border-0 flex items-center gap-2"
                    >
                      <span className="text-gray-400">#</span>
                      <span className="text-sm font-medium text-gray-900">{tag.label}</span>
                      <span className="text-xs text-gray-400">{tag.category}</span>
                      {tag.scope !== 'global' && (
                        <span className="text-xs text-gray-400">· {tag.scope}</span>
                      )}
                      <span className="ml-auto text-xs text-gray-400">{tag.usage_count}×</span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : results.length === 0 ? (
            <div className="px-4 py-3 text-sm text-gray-400">
              No results for &ldquo;{query}&rdquo;
            </div>
          ) : (
            <ul>
              {results.map(result => (
                <li key={result.entity_id}>
                  <button
                    onMouseDown={() => handleSelect(result)}
                    className="w-full text-left px-4 py-3
                               hover:bg-gray-50 border-b last:border-0
                               transition-colors"
                  >
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="text-xs text-gray-400
                                       uppercase tracking-wide font-medium">
                        {result.entity_kind}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-gray-900
                                  truncate">
                      {result.title}
                    </p>
                    {result.body && (
                      <p className="text-xs text-gray-400 truncate mt-0.5">
                        {result.body}
                      </p>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}