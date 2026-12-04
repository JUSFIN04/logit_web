'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import TagBadge, { SCOPE_META } from './TagBadge'
import type { TagContext } from './TagPicker'
import ShareButton from '@/components/documents/ShareButton'
import { contextFeedHref } from '@/lib/discussions'

export type StudioTag = {
  id:                string
  code:              string
  label:             string
  description:       string | null
  category:          string
  color:             string | null
  icon:              string | null
  scope:             string
  scope_entity_id:   string | null
  scope_entity_kind: string | null
  created_by:        string | null
  is_platform:       boolean
  is_active:         boolean
  usage_count:       number
  created_at:        string
  tag_synonyms:      { id: string; synonym: string }[]
}

type Category = { code: string; label: string; icon: string | null }

const SCOPES = ['personal', 'private', 'local', 'global'] as const
type Filter = 'all' | typeof SCOPES[number] | 'archived'

const TAG_SELECT = `
  id, code, label, description, category, color, icon,
  scope, scope_entity_id, scope_entity_kind,
  created_by, is_platform, is_active, usage_count, created_at,
  tag_synonyms ( id, synonym )
`

function slugify(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

function friendlyError(err: { code?: string; message: string }, scope: string) {
  if (err.code === '23505') {
    return scope === 'local'
      ? 'That code is already used by a local tag in this context.'
      : scope === 'global'
        ? 'A global tag with that code already exists.'
        : 'You already have a personal/private tag with that code.'
  }
  return err.message
}

const inputCls = `w-full border border-gray-300 rounded-lg px-3 py-2 text-sm
                  focus:outline-none focus:ring-2 focus:ring-blue-500`

type LiteTag = { id: string; code: string; label: string; category: string; color: string | null; scope: string }

function TagLookup({
  placeholder, excludeIds, scopeIds, onPick,
}: {
  placeholder: string
  excludeIds:  string[]
  scopeIds:    string[]
  onPick:      (t: LiteTag) => void
}) {
  const [q, setQ] = useState('')
  const [options, setOptions] = useState<LiteTag[]>([])

  useEffect(() => {
    const query = q.trim()
    if (!query) return
    const timer = setTimeout(async () => {
      const { data } = await createClient().rpc('search_tags', {
        p_query: query, p_limit: 8, p_scope_ids: scopeIds.length ? scopeIds : null,
      })
      setOptions(((data ?? []) as LiteTag[]).filter(t => !excludeIds.includes(t.id)))
    }, 200)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q])

  const visibleOptions = q.trim() ? options : []

  return (
    <div className="relative">
      <input value={q} onChange={e => setQ(e.target.value)} placeholder={placeholder}
        onBlur={() => setTimeout(() => setOptions([]), 150)}
        className="text-xs border border-dashed border-gray-300 rounded-full px-2 py-0.5 w-40
                   focus:outline-none focus:border-blue-500" />
      {visibleOptions.length > 0 && (
        <div className="absolute top-full left-0 mt-1 w-60 bg-white border rounded-lg shadow-lg z-50 overflow-hidden">
          {visibleOptions.map(t => (
            <button key={t.id} type="button"
              onMouseDown={() => { onPick(t); setQ(''); setOptions([]) }}
              className="w-full text-left px-3 py-1.5 text-xs hover:bg-gray-50 flex items-center gap-1.5">
              {SCOPE_META[t.scope]?.icon} <span className="font-medium">{t.label}</span>
              <span className="text-gray-400">{t.category}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

type Usage = { entity_id: string; entity_kind: string; title: string; link_id: string; link_kind: string; added_at: string }

function TagTools({
  tag, contexts, onMerged,
}: {
  tag:      StudioTag
  contexts: TagContext[]
  onMerged: () => void
}) {
  const supabase = createClient()
  const [parents,  setParents]  = useState<{ relId: string; tag: LiteTag }[]>([])
  const [children, setChildren] = useState<LiteTag[]>([])
  const [usage,    setUsage]    = useState<Usage[] | null>(null)
  const [mergeTarget, setMergeTarget] = useState<LiteTag | null>(null)
  const [error, setError] = useState<string | null>(null)
  const scopeIds = contexts.map(c => c.id)

  useEffect(() => {
    const cols = 'id, code, label, category, color, scope'
    Promise.all([
      supabase.from('tag_relationships')
        .select(`id, to:tags!tag_relationships_to_tag_id_fkey ( ${cols} )`)
        .eq('from_tag_id', tag.id).eq('relationship', 'child'),
      supabase.from('tag_relationships')
        .select(`from:tags!tag_relationships_from_tag_id_fkey ( ${cols} )`)
        .eq('to_tag_id', tag.id).eq('relationship', 'child'),
    ]).then(([p, c]) => {
      const one = <T,>(v: T | T[] | null) => (Array.isArray(v) ? v[0] : v) ?? null
      setParents((p.data ?? []).flatMap(r => {
        const t = one(r.to as LiteTag | LiteTag[] | null)
        return t ? [{ relId: r.id as string, tag: t }] : []
      }))
      setChildren((c.data ?? []).flatMap(r => {
        const t = one(r.from as LiteTag | LiteTag[] | null)
        return t ? [t] : []
      }))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tag.id])

  async function addParent(parent: LiteTag) {
    setError(null)
    const { data: { user } } = await supabase.auth.getUser()
    const { data, error } = await supabase.from('tag_relationships')
      .insert({ from_tag_id: tag.id, to_tag_id: parent.id, relationship: 'child', created_by: user?.id })
      .select('id').single()
    if (error) return setError(error.code === '23505' ? 'Already a parent.' : error.message)
    setParents(prev => [...prev, { relId: data.id, tag: parent }])
  }

  async function removeParent(relId: string) {
    const { error } = await supabase.from('tag_relationships').delete().eq('id', relId)
    if (error) return setError(error.message)
    setParents(prev => prev.filter(p => p.relId !== relId))
  }

  async function loadUsage() {
    const { data, error } = await supabase.rpc('get_tag_usage', { p_tag_id: tag.id, p_limit: 100 })
    if (error) return setError(error.message)
    setUsage((data ?? []) as Usage[])
  }

  async function merge() {
    if (!mergeTarget) return
    if (!confirm(`Merge "${tag.label}" into "${mergeTarget.label}"? "${tag.label}" will be deleted and its ${tag.usage_count} use(s) moved.`)) return
    setError(null)
    const { error } = await supabase.rpc('merge_tags', { p_source: tag.id, p_target: mergeTarget.id })
    if (error) return setError(error.message)
    onMerged()
  }

  return (
    <div className="space-y-3 border-t pt-4">
      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="space-y-1.5">
        <span className="text-xs font-medium text-gray-500">Parent tags</span>
        <p className="text-xs text-gray-400">Searching for a parent also finds content tagged with this tag.</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {parents.map(p => (
            <TagBadge key={p.relId} tag={p.tag} size="xs" onRemove={() => removeParent(p.relId)} />
          ))}
          <TagLookup placeholder="+ parent tag" scopeIds={scopeIds}
            excludeIds={[tag.id, ...parents.map(p => p.tag.id), ...children.map(c => c.id)]}
            onPick={addParent} />
        </div>
        {children.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-xs text-gray-400">Sub-tags:</span>
            {children.map(c => <TagBadge key={c.id} tag={c} size="xs" />)}
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <span className="text-xs font-medium text-gray-500">Merge into another tag</span>
        <div className="flex flex-wrap items-center gap-2">
          {mergeTarget ? (
            <>
              <TagBadge tag={mergeTarget} size="xs" onRemove={() => setMergeTarget(null)} />
              <button type="button" onClick={merge}
                className="text-xs bg-amber-500 text-white px-3 py-1 rounded-lg hover:bg-amber-600">
                Merge
              </button>
            </>
          ) : (
            <TagLookup placeholder="Pick target tag" scopeIds={scopeIds}
              excludeIds={[tag.id]} onPick={setMergeTarget} />
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center gap-3">
          <span className="text-xs font-medium text-gray-500">Where it’s used</span>
          {usage === null && (
            <button type="button" onClick={loadUsage} className="text-xs text-blue-600 hover:underline">
              Show
            </button>
          )}
          <Link href={`/tags/search?tags=${tag.id}`} className="text-xs text-blue-600 hover:underline">
            Open in tag search →
          </Link>
        </div>
        {usage && (usage.length === 0 ? (
          <p className="text-xs text-gray-400">Not used anywhere yet.</p>
        ) : (
          <ul className="max-h-48 overflow-y-auto divide-y border rounded-lg bg-white">
            {usage.map(u => (
              <li key={u.entity_id} className="px-3 py-1.5 text-xs flex items-center gap-2">
                <span className="text-gray-400 w-24 shrink-0">{u.entity_kind.replace('_', ' ')}</span>
                {u.link_kind === 'document' ? (
                  <Link href={`/documents/${u.link_id}`} className="text-gray-800 hover:text-blue-600 truncate">
                    {u.title}
                  </Link>
                ) : (
                  <span className="text-gray-800 truncate">{u.title}</span>
                )}
              </li>
            ))}
          </ul>
        ))}
      </div>
    </div>
  )
}

function ScopeFields({
  scope, contextId, contexts, onScope, onContext,
}: {
  scope:     string
  contextId: string
  contexts:  TagContext[]
  onScope:   (s: string) => void
  onContext: (id: string) => void
}) {
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        {SCOPES.map(s => {
          const disabled = s === 'local' && contexts.length === 0
          return (
            <button
              key={s}
              type="button"
              disabled={disabled}
              onClick={() => onScope(s)}
              title={disabled ? 'Create a folder or join a group first' : SCOPE_META[s].hint}
              className={`px-2 py-1.5 rounded-lg border text-xs font-medium transition-colors
                ${scope === s
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-white text-gray-600 border-gray-200 hover:border-blue-300'}
                disabled:opacity-40 disabled:cursor-not-allowed`}
            >
              {SCOPE_META[s].icon || '🌐'} {SCOPE_META[s].label}
            </button>
          )
        })}
      </div>
      <p className="text-xs text-gray-400">{SCOPE_META[scope]?.hint}</p>
      {scope === 'local' && (
        <select value={contextId} onChange={e => onContext(e.target.value)} className={inputCls}>
          {contexts.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      )}
    </div>
  )
}

function TagEditor({
  tag, contexts, categories, onSaved, onDeleted, onClose,
  canDelete, canChangeScope,
}: {
  tag:        StudioTag
  contexts:   TagContext[]
  categories: Category[]
  onSaved:    (t: StudioTag) => void
  onDeleted:  (id: string) => void
  onClose:    () => void
  canDelete:  boolean
  canChangeScope: boolean
}) {
  const supabase = createClient()
  const router = useRouter()
  const [draft, setDraft] = useState({
    label:       tag.label,
    code:        tag.code,
    description: tag.description ?? '',
    category:    tag.category,
    color:       tag.color ?? '',
    scope:       tag.scope,
    contextId:   tag.scope_entity_id ?? contexts[0]?.id ?? '',
  })
  const [synonym, setSynonym] = useState('')
  const [busy,    setBusy]    = useState(false)
  const [error,   setError]   = useState<string | null>(null)

  async function save(extra: Partial<StudioTag> = {}) {
    const context = contexts.find(c => c.id === draft.contextId)
    if (draft.scope === 'local' && !context) {
      setError('Pick a folder or group for this local tag.')
      return
    }
    setBusy(true)
    setError(null)
    const { data, error } = await supabase
      .from('tags')
      .update({
        label:             draft.label.trim(),
        code:              slugify(draft.code) || slugify(draft.label),
        description:       draft.description.trim() || null,
        category:          draft.category,
        color:             draft.color || null,
        scope:             draft.scope,
        scope_entity_id:   draft.scope === 'local' ? context!.id : null,
        scope_entity_kind: draft.scope === 'local' ? context!.kind : null,
        ...extra,
      })
      .eq('id', tag.id)
      .select(TAG_SELECT)
      .single()
    setBusy(false)
    if (error) return setError(friendlyError(error, draft.scope))
    onSaved(data as StudioTag)
  }

  async function remove() {
    if (!confirm(`Delete "${tag.label}"? It will be removed from ${tag.usage_count} item(s).`)) return
    setBusy(true)
    const { error } = await supabase.from('tags').delete().eq('id', tag.id)
    setBusy(false)
    if (error) return setError(error.message)
    onDeleted(tag.id)
  }

  async function addSynonym() {
    const value = synonym.trim()
    if (!value) return
    const { data: { user } } = await supabase.auth.getUser()
    const { data, error } = await supabase
      .from('tag_synonyms')
      .insert({ tag_id: tag.id, synonym: value, created_by: user?.id })
      .select('id, synonym')
      .single()
    if (error) return setError(error.code === '23505' ? 'That synonym already exists.' : error.message)
    setSynonym('')
    onSaved({ ...tag, tag_synonyms: [...tag.tag_synonyms, data] })
  }

  async function removeSynonym(id: string) {
    const { error } = await supabase.from('tag_synonyms').delete().eq('id', id)
    if (error) return setError(error.message)
    onSaved({ ...tag, tag_synonyms: tag.tag_synonyms.filter(s => s.id !== id) })
  }

  const set = (k: keyof typeof draft) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setDraft(d => ({ ...d, [k]: e.target.value }))

  return (
    <div className="border-t bg-gray-50 p-4 space-y-4">
      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="space-y-1">
          <span className="text-xs font-medium text-gray-500">Label</span>
          <input value={draft.label} onChange={set('label')} className={inputCls} />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-medium text-gray-500">Code</span>
          <input value={draft.code} onChange={set('code')} className={inputCls + ' font-mono'} />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-medium text-gray-500">Category</span>
          <select value={draft.category} onChange={set('category')} className={inputCls}>
            {categories.map(c => <option key={c.code} value={c.code}>{c.icon} {c.label}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-xs font-medium text-gray-500">Color</span>
          <div className="flex gap-2">
            <input type="color" value={draft.color || '#6b7280'} onChange={set('color')}
              className="h-9 w-12 border rounded cursor-pointer" />
            {draft.color && (
              <button type="button" onClick={() => setDraft(d => ({ ...d, color: '' }))}
                className="text-xs text-gray-500 hover:underline">
                Use category color
              </button>
            )}
          </div>
        </label>
      </div>

      <label className="block space-y-1">
        <span className="text-xs font-medium text-gray-500">Description</span>
        <textarea rows={2} value={draft.description} onChange={set('description')}
          className={inputCls + ' resize-none'} />
      </label>

      {canChangeScope ? (
        <div className="space-y-1">
          <span className="text-xs font-medium text-gray-500">Scope</span>
          <ScopeFields
            scope={draft.scope}
            contextId={draft.contextId}
            contexts={contexts}
            onScope={s => setDraft(d => ({ ...d, scope: s }))}
            onContext={id => setDraft(d => ({ ...d, contextId: id }))}
          />
        </div>
      ) : (
        <p className="text-xs text-gray-500">Scope: {SCOPE_META[draft.scope]?.label ?? draft.scope}</p>
      )}

      <div className="space-y-1.5">
        <span className="text-xs font-medium text-gray-500">Synonyms</span>
        <div className="flex flex-wrap gap-1.5">
          {tag.tag_synonyms.map(s => (
            <span key={s.id}
              className="inline-flex items-center gap-1 text-xs bg-white border rounded-full px-2 py-0.5">
              {s.synonym}
              <button type="button" onClick={() => removeSynonym(s.id)}
                className="text-gray-400 hover:text-red-600">×</button>
            </span>
          ))}
          <input
            value={synonym}
            onChange={e => setSynonym(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addSynonym() } }}
            placeholder="+ synonym"
            className="text-xs border border-dashed border-gray-300 rounded-full px-2 py-0.5 w-28
                       focus:outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {canChangeScope && (
        <TagTools
          tag={tag}
          contexts={contexts}
          onMerged={() => { onDeleted(tag.id); router.refresh() }}
        />
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button type="button" disabled={busy || !draft.label.trim()} onClick={() => save()}
          className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium
                     hover:bg-blue-700 disabled:opacity-50">
          Save
        </button>
        <button type="button" disabled={busy} onClick={() => save({ is_active: !tag.is_active })}
          className="border px-3 py-2 rounded-lg text-sm text-gray-600 hover:bg-white">
          {tag.is_active ? 'Archive' : 'Restore'}
        </button>
        <button type="button" onClick={onClose}
          className="px-3 py-2 text-sm text-gray-500 hover:text-gray-700">
          Close
        </button>
        {canDelete && (
          <button type="button" disabled={busy} onClick={remove}
            className="ml-auto px-3 py-2 text-sm text-red-600 hover:bg-red-50 rounded-lg">
            Delete
          </button>
        )}
      </div>
    </div>
  )
}

export default function TagStudio({
  userId,
  initialTags,
  contexts,
  categories,
  shareableTagIds,
  editableTagIds,
}: {
  userId: string
  initialTags: StudioTag[]
  contexts: TagContext[]
  categories: Category[]
  shareableTagIds: string[]
  editableTagIds: string[]
}) {
  const supabase = createClient()
  const [tags,       setTags]       = useState(initialTags)
  const [filter,     setFilter]     = useState<Filter>('all')
  const [search,     setSearch]     = useState('')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [creating,   setCreating]   = useState(false)
  const [error,      setError]      = useState<string | null>(null)
  const [form, setForm] = useState({
    label: '', category: 'topic', scope: 'personal', contextId: contexts[0]?.id ?? '',
  })

  const contextLabel = useMemo(
    () => Object.fromEntries(contexts.map(c => [c.id, c.label])),
    [contexts],
  )

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: 0, archived: 0 }
    for (const t of tags) {
      if (!t.is_active) { c.archived++; continue }
      c.all++
      c[t.scope] = (c[t.scope] ?? 0) + 1
    }
    return c
  }, [tags])

  const visible = tags.filter(t => {
    if (filter === 'archived' ? t.is_active : !t.is_active) return false
    if (filter !== 'all' && filter !== 'archived' && t.scope !== filter) return false
    const q = search.trim().toLowerCase()
    if (!q) return true
    return t.label.toLowerCase().includes(q)
      || t.code.includes(q)
      || t.tag_synonyms.some(s => s.synonym.toLowerCase().includes(q))
  })

  async function createTag(e: React.FormEvent) {
    e.preventDefault()
    const label = form.label.trim()
    const context = contexts.find(c => c.id === form.contextId)
    if (!label || (form.scope === 'local' && !context)) return
    setCreating(true)
    setError(null)
    const { data, error } = await supabase
      .from('tags')
      .insert({
        code:              slugify(label),
        label,
        category:          form.category,
        scope:             form.scope,
        scope_entity_id:   form.scope === 'local' ? context!.id : null,
        scope_entity_kind: form.scope === 'local' ? context!.kind : null,
        created_by:        userId,
      })
      .select(TAG_SELECT)
      .single()
    setCreating(false)
    if (error) return setError(friendlyError(error, form.scope))
    setTags(prev => [data as StudioTag, ...prev])
    setForm(f => ({ ...f, label: '' }))
  }

  const filters: { key: Filter; label: string }[] = [
    { key: 'all', label: 'All' },
    ...SCOPES.map(s => ({ key: s as Filter, label: `${SCOPE_META[s].icon || '🌐'} ${SCOPE_META[s].label}` })),
    { key: 'archived', label: '🗄 Archived' },
  ]

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Tag Studio</h1>
          <p className="text-sm text-gray-500">
            Create and organize your personal, private, local and global tags.
          </p>
        </div>
        <Link href="/tags" className="text-sm text-blue-600 hover:underline shrink-0">
          Browse global tags →
        </Link>
      </div>

      <form onSubmit={createTag} className="bg-white border rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-semibold text-gray-700">New tag</h2>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            value={form.label}
            onChange={e => setForm(f => ({ ...f, label: e.target.value }))}
            placeholder="Tag name"
            className={inputCls + ' flex-1'}
          />
          <select value={form.category}
            onChange={e => setForm(f => ({ ...f, category: e.target.value }))}
            className={inputCls + ' sm:w-40'}>
            {categories.map(c => <option key={c.code} value={c.code}>{c.icon} {c.label}</option>)}
          </select>
          <button type="submit" disabled={creating || !form.label.trim()}
            className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium
                       hover:bg-blue-700 disabled:opacity-50 shrink-0">
            {creating ? 'Creating…' : 'Create'}
          </button>
        </div>
        {form.label.trim() && (
          <p className="text-xs text-gray-400">
            Code: <span className="font-mono">{slugify(form.label)}</span>
          </p>
        )}
        <ScopeFields
          scope={form.scope}
          contextId={form.contextId}
          contexts={contexts}
          onScope={s => setForm(f => ({ ...f, scope: s }))}
          onContext={id => setForm(f => ({ ...f, contextId: id }))}
        />
      </form>

      <div className="flex flex-wrap items-center gap-2">
        {filters.map(f => (
          <button key={f.key} type="button" onClick={() => setFilter(f.key)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors
              ${filter === f.key
                ? 'bg-gray-900 text-white border-gray-900'
                : 'bg-white text-gray-600 border-gray-200 hover:border-gray-400'}`}>
            {f.label} <span className="opacity-60">{counts[f.key] ?? 0}</span>
          </button>
        ))}
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Filter tags…"
          className="ml-auto border border-gray-300 rounded-lg px-3 py-1.5 text-sm w-48
                     focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>

      <div className="bg-white border rounded-xl divide-y overflow-hidden">
        {visible.length === 0 && (
          <p className="p-8 text-center text-sm text-gray-400">No tags here yet.</p>
        )}
        {visible.map(tag => {
          const own = tag.created_by === userId
          const expanded = expandedId === tag.id
          return (
            <div key={tag.id}>
              <div className="flex items-center gap-3 px-4 py-3">
                <TagBadge tag={tag} />
                <span className="font-mono text-xs text-gray-400 truncate">{tag.code}</span>
                {tag.scope === 'local' && tag.scope_entity_id && (
                  <span className="text-xs text-gray-500 truncate">
                    in {contextLabel[tag.scope_entity_id] ?? 'shared context'}
                  </span>
                )}
                {!own && <span className="text-xs text-gray-400">by another member</span>}
                {shareableTagIds.includes(tag.id) && !tag.is_platform && (
                  <ShareButton entityTable="tags" entityId={tag.id} />
                )}
                <span className="ml-auto text-xs text-gray-400 shrink-0">
                  {tag.usage_count} use{tag.usage_count === 1 ? '' : 's'}
                </span>
                <Link href={`/tags/${tag.id}`}
                  className="text-xs text-blue-600 hover:underline shrink-0">
                  View
                </Link>
                {tag.is_active && <Link href={contextFeedHref('tags', tag.id)} className="text-xs text-blue-600 hover:underline shrink-0">Feed</Link>}
                {(own || editableTagIds.includes(tag.id)) && !tag.is_platform && (
                  <button type="button" onClick={() => setExpandedId(expanded ? null : tag.id)}
                    className="text-xs text-gray-600 hover:text-gray-900 shrink-0">
                    {expanded ? 'Close' : 'Edit'}
                  </button>
                )}
              </div>
              {expanded && (
                <TagEditor
                  tag={tag}
                  contexts={contexts}
                  categories={categories}
                  canDelete={own || shareableTagIds.includes(tag.id)}
                  canChangeScope={own || shareableTagIds.includes(tag.id)}
                  onSaved={t => setTags(prev => prev.map(x => (x.id === t.id ? t : x)))}
                  onDeleted={id => { setTags(prev => prev.filter(x => x.id !== id)); setExpandedId(null) }}
                  onClose={() => setExpandedId(null)}
                />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
