'use client'

import { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import TagBadge, { SCOPE_META } from './TagBadge'

type Tag = {
  id:          string
  code:        string
  label:       string
  description: string | null
  category:    string
  color:       string | null
  icon:        string | null
  usage_count: number
  scope:       string
}

type EntityTag = {
  tag_id:   string
  code:     string
  label:    string
  category: string
  color:    string | null
  scope?:   string | null
}

export type TagContext = { id: string; kind: string; label: string }

export default function TagPicker({
  entityId,
  entityKind,
  initialTags = [],
  editable = true,
  localContexts = [],
  compact = false,
  onChange,
}: {
  entityId:    string
  entityKind:  string
  initialTags?: EntityTag[]
  editable?:   boolean
  localContexts?: TagContext[]
  compact?:    boolean
  onChange?:   (tags: EntityTag[]) => void
}) {
  const [tags,       setTags]       = useState<EntityTag[]>(initialTags)
  const [query,      setQuery]      = useState('')
  const [results,    setResults]    = useState<Tag[]>([])
  const [loading,    setLoading]    = useState(false)
  const [open,       setOpen]       = useState(false)
  const [creating,   setCreating]   = useState(false)
  const [newLabel,   setNewLabel]   = useState('')
  const [newCat,     setNewCat]     = useState('topic')
  const [newScope,   setNewScope]   = useState('personal')
  const [newContext, setNewContext] = useState(localContexts[0]?.id ?? '')
  const [error,      setError]      = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const supabase = createClient()
  const scopeIds = localContexts.map(c => c.id)

  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const firstRender = useRef(true)
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return }
    onChangeRef.current?.(tags)
  }, [tags])

  useEffect(() => {
    if (!editable) return
    const timer = setTimeout(async () => {
      if (query.trim().length < 1) {
        setResults([])
        return
      }
      setLoading(true)
      const { data } = await supabase.rpc('search_tags', {
        p_query:     query.trim(),
        p_limit:     10,
        p_scope_ids: scopeIds.length ? scopeIds : null,
      })
      // filter out already-applied tags
      setResults((data ?? []).filter(
        (t: Tag) => !tags.find(et => et.tag_id === t.id)
      ))
      setLoading(false)
    }, 200)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, tags, editable])

  async function addTag(tag: Tag) {
    setError(null)
    const { error } = await supabase
      .from('entity_tags')
      .insert({
        tag_id:      tag.id,
        entity_id:   entityId,
        entity_kind: entityKind,
        added_by:    (await supabase.auth.getUser()).data.user?.id,
      })

    if (!error) {
      setTags(prev => [...prev, {
        tag_id:   tag.id,
        code:     tag.code,
        label:    tag.label,
        category: tag.category,
        color:    tag.color,
        scope:    tag.scope,
      }])
      setQuery('')
      setResults([])
      setOpen(false)
    } else {
      setError(error.message)
    }
  }

  async function removeTag(tagId: string) {
    setError(null)
    const { error } = await supabase
      .from('entity_tags')
      .delete()
      .eq('tag_id',    tagId)
      .eq('entity_id', entityId)

    if (!error) {
      setTags(prev => prev.filter(t => t.tag_id !== tagId))
    } else {
      setError(error.message)
    }
  }

  async function createAndAddTag() {
    const label = (newLabel || query).trim()
    if (!label) return
    const context = localContexts.find(c => c.id === newContext)
    if (newScope === 'local' && !context) return
    setCreating(true)
    setError(null)

    const code = label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')

    const { data: tag, error } = await supabase
      .from('tags')
      .insert({
        code,
        label,
        category:   newCat,
        scope:      newScope,
        scope_entity_id:   newScope === 'local' ? context!.id : null,
        scope_entity_kind: newScope === 'local' ? context!.kind : null,
        created_by: (await supabase.auth.getUser()).data.user?.id,
      })
      .select()
      .single()

    if (!error && tag) {
      await addTag(tag)
      setNewLabel('')
    } else if (error) {
      setError(error.code === '23505'
        ? `A ${newScope} tag "${code}" already exists — search for it instead.`
        : error.message)
    }
    setCreating(false)
  }

  return (
    <div className={compact ? 'flex flex-wrap items-center gap-1.5' : undefined}>
      {/* applied tags */}
      {tags.length > 0 && (
        <div className={compact ? 'contents' : 'flex flex-wrap gap-1.5 mb-2'}>
          {tags.map(tag => editable ? (
            <TagBadge
              key={tag.tag_id}
              tag={tag}
              size={compact ? 'xs' : 'sm'}
              onRemove={() => removeTag(tag.tag_id)}
            />
          ) : (
            <Link key={tag.tag_id} href={`/tags/search?tags=${tag.tag_id}`}
              onClick={e => e.stopPropagation()}>
              <TagBadge tag={tag} size={compact ? 'xs' : 'sm'} />
            </Link>
          ))}
        </div>
      )}
      {error && !open && <p className="text-xs text-red-600 mb-1">{error}</p>}

      {/* add tag input */}
      {editable && (
        <div className="relative">
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => { setQuery(e.target.value); setOpen(true) }}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            placeholder="Add tag..."
            className="text-xs border border-dashed border-gray-300
                       rounded-full px-3 py-1 text-gray-600
                       hover:border-blue-400 focus:border-blue-500
                       focus:outline-none transition-colors w-32
                       focus:w-48"
          />

          {open && (query.length > 0) && (
            <div className="absolute top-full left-0 mt-1 w-64
                            bg-white border border-gray-200 rounded-xl
                            shadow-lg z-50 overflow-hidden">

              {/* search results */}
              {results.length > 0 && (
                <div>
                  {results.map(tag => (
                    <button
                      key={tag.id}
                      onMouseDown={() => addTag(tag)}
                      className="w-full text-left px-4 py-2.5
                                 hover:bg-gray-50 border-b last:border-0
                                 transition-colors flex items-center
                                 justify-between gap-2"
                    >
                      <div>
                        <span className="text-sm font-medium text-gray-900">
                          {SCOPE_META[tag.scope]?.icon && (
                            <span className="mr-1" title={SCOPE_META[tag.scope].label}>
                              {SCOPE_META[tag.scope].icon}
                            </span>
                          )}
                          {tag.label}
                        </span>
                        <span className="text-xs text-gray-400 ml-2">
                          {tag.category}
                        </span>
                      </div>
                      {tag.usage_count > 0 && (
                        <span className="text-xs text-gray-400 shrink-0">
                          {tag.usage_count}×
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}

              {/* loading */}
              {loading && (
                <div className="px-4 py-3 text-xs text-gray-400">
                  Searching...
                </div>
              )}

              {/* create new tag */}
              {query.length >= 2 && !loading && (
                <div className="border-t p-3 space-y-2">
                  <p className="text-xs font-medium text-gray-500">
                    Create &ldquo;{query}&rdquo;
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newLabel || query}
                      onChange={e => setNewLabel(e.target.value)}
                      placeholder="Tag label"
                      className="flex-1 border border-gray-300 rounded
                                 px-2 py-1 text-xs focus:outline-none
                                 focus:ring-1 focus:ring-blue-500"
                      onMouseDown={e => e.stopPropagation()}
                    />
                    <select
                      value={newCat}
                      onChange={e => setNewCat(e.target.value)}
                      className="border border-gray-300 rounded px-2 py-1
                                 text-xs focus:outline-none"
                      onMouseDown={e => e.stopPropagation()}
                    >
                      <option value="topic">Topic</option>
                      <option value="skill">Skill</option>
                      <option value="type">Type</option>
                      <option value="status">Status</option>
                      <option value="quality">Quality</option>
                      <option value="language">Language</option>
                      <option value="custom">Custom</option>
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <select
                      value={newScope}
                      onChange={e => setNewScope(e.target.value)}
                      title={SCOPE_META[newScope]?.hint}
                      className="flex-1 border border-gray-300 rounded px-2 py-1
                                 text-xs focus:outline-none"
                      onMouseDown={e => e.stopPropagation()}
                    >
                      <option value="personal">👤 Personal</option>
                      <option value="private">🔒 Private</option>
                      <option value="global">🌐 Global</option>
                      {localContexts.length > 0 && (
                        <option value="local">📌 Local</option>
                      )}
                    </select>
                    {newScope === 'local' && (
                      <select
                        value={newContext}
                        onChange={e => setNewContext(e.target.value)}
                        className="flex-1 border border-gray-300 rounded px-2 py-1
                                   text-xs focus:outline-none"
                        onMouseDown={e => e.stopPropagation()}
                      >
                        {localContexts.map(c => (
                          <option key={c.id} value={c.id}>{c.label}</option>
                        ))}
                      </select>
                    )}
                  </div>
                  {error && <p className="text-xs text-red-600">{error}</p>}
                  <button
                    onMouseDown={createAndAddTag}
                    disabled={creating}
                    className="w-full bg-blue-600 text-white text-xs
                               py-1.5 rounded font-medium hover:bg-blue-700
                               disabled:opacity-50 transition-colors"
                  >
                    {creating ? 'Creating...' : '+ Create tag'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}