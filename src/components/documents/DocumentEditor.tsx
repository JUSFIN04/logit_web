'use client'

import { useState } from 'react'

type DocumentItem = {
  id:         string
  type:       string
  content:    Record<string, unknown> | null
  order_key:  string | null
  created_at: string
}

type Document = {
  id:          string
  title:       string
  visibility:  string
  description: string | null
}

// ── item renderers ────────────────────────────────────────────
function TextItem({ content }: { content: Record<string, unknown> | null }) {
  return (
    <p className="text-gray-800 whitespace-pre-wrap leading-relaxed">
      {(content?.text as string) ?? ''}
    </p>
  )
}

function LinkItem({ content }: { content: Record<string, unknown> | null }) {
  const url   = content?.url as string | undefined
  const label = content?.label as string | undefined
  if (!url) return <p className="text-gray-400 text-sm italic">No URL set</p>
  return (
  <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-2 text-blue-600
                 hover:text-blue-800 underline text-sm break-all"
    >
      🔗 {label || url}
    </a>
  )
}

function MediaItem({ content }: { content: Record<string, unknown> | null }) {
  const url     = content?.url as string | undefined
  const caption = content?.caption as string | undefined
  if (!url) return <p className="text-gray-400 text-sm italic">No media URL</p>
  if (/\.(mp4|webm|ogg)$/i.test(url)) {
    return (
      <div>
        <video controls className="max-w-full rounded-lg border">
          <source src={url} />
        </video>
        {caption && (
          <p className="text-xs text-gray-400 mt-1">{caption}</p>
        )}
      </div>
    )
  }
  return (
    <div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt={caption ?? ''}
        className="max-w-full rounded-lg border"
      />
      {caption && (
        <p className="text-xs text-gray-400 mt-1">{caption}</p>
      )}
    </div>
  )
}

function PollItem({ content }: { content: Record<string, unknown> | null }) {
  const question = content?.question as string | undefined
  const options  = content?.options as string[] | undefined
  return (
    <div className="border rounded-lg p-4 space-y-2">
      <p className="text-sm font-medium text-gray-900">
        📊 {question ?? 'Poll'}
      </p>
      {options?.map((opt, i) => (
        <div key={i}
             className="flex items-center gap-2 text-sm text-gray-700">
          <div className="w-4 h-4 rounded-full border-2 border-gray-300" />
          {opt}
        </div>
      ))}
    </div>
  )
}

function ReferenceItem({ content }: { content: Record<string, unknown> | null }) {
  return (
    <div className="border-l-4 border-blue-300 pl-3 py-1">
      <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">
        Reference
      </p>
      <p className="text-sm text-gray-700">
        {(content?.title as string) ?? (content?.entity_id as string) ?? 'Linked entity'}
      </p>
    </div>
  )
}

function renderItem(item: DocumentItem) {
  switch (item.type) {
    case 'text':      return <TextItem      content={item.content} />
    case 'link':      return <LinkItem      content={item.content} />
    case 'media':     return <MediaItem     content={item.content} />
    case 'poll':      return <PollItem      content={item.content} />
    case 'reference': return <ReferenceItem content={item.content} />
    default:
      return (
        <p className="text-xs text-gray-400 italic">
          [{item.type} — preview not yet supported]
        </p>
      )
  }
}

// ── add item form ─────────────────────────────────────────────
type ItemType = 'text' | 'link' | 'media'

function AddItemForm({
  documentId,
  onAdd,
}: {
  documentId: string
  onAdd:      (item: DocumentItem) => void
}) {
  const [type,    setType]    = useState<ItemType>('text')
  const [open,    setOpen]    = useState(false)
  const [adding,  setAdding]  = useState(false)
  const [error,   setError]   = useState<string | null>(null)

  // per-type state
  const [text,    setText]    = useState('')
  const [url,     setUrl]     = useState('')
  const [label,   setLabel]   = useState('')
  const [caption, setCaption] = useState('')

  function buildContent() {
    switch (type) {
      case 'text':  return { text }
      case 'link':  return { url, label: label || url }
      case 'media': return { url, caption }
    }
  }

  function isValid() {
    if (type === 'text')  return text.trim().length > 0
    if (type === 'link')  return url.trim().length > 0
    if (type === 'media') return url.trim().length > 0
    return false
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault()
    setAdding(true)
    setError(null)

    const res = await fetch(
      `/api/documents/${documentId}/items`,
      {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, content: buildContent() }),
      }
    )

    const data = await res.json()
    if (!res.ok) {
      setError(data.error || 'Failed to add item')
      setAdding(false)
      return
    }

    onAdd(data)
    setText(''); setUrl(''); setLabel(''); setCaption('')
    setOpen(false)
    setAdding(false)
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="w-full border-2 border-dashed border-gray-200
                   rounded-lg py-4 text-sm text-gray-400
                   hover:border-blue-300 hover:text-blue-500
                   transition-colors"
      >
        + Add content
      </button>
    )
  }

  return (
    <form
      onSubmit={handleAdd}
      className="bg-white border rounded-lg p-4 space-y-3"
    >
      {error && <p className="text-red-600 text-sm">{error}</p>}

      {/* type selector */}
      <div className="flex gap-2">
        {(['text','link','media'] as ItemType[]).map(t => (
          <button
            key={t}
            type="button"
            onClick={() => setType(t)}
            className={`
              px-3 py-1.5 rounded text-xs font-medium border
              transition-colors capitalize
              ${type === t
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-white text-gray-600 border-gray-300'}
            `}
          >
            {t === 'text'  && '📝 '}
            {t === 'link'  && '🔗 '}
            {t === 'media' && '🖼 '}
            {t}
          </button>
        ))}
      </div>

      {/* type-specific fields */}
      {type === 'text' && (
        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder="Write something..."
          rows={4}
          autoFocus
          className="w-full border border-gray-300 rounded px-3 py-2
                     text-sm focus:outline-none focus:ring-2
                     focus:ring-blue-500 resize-none"
        />
      )}

      {type === 'link' && (
        <div className="space-y-2">
          <input
            type="url"
            value={url}
            onChange={e => setUrl(e.target.value)}
            placeholder="https://..."
            autoFocus
            required
            className="w-full border border-gray-300 rounded px-3 py-2
                       text-sm focus:outline-none focus:ring-2
                       focus:ring-blue-500"
          />
          <input
            type="text"
            value={label}
            onChange={e => setLabel(e.target.value)}
            placeholder="Label (optional)"
            className="w-full border border-gray-300 rounded px-3 py-2
                       text-sm focus:outline-none focus:ring-2
                       focus:ring-blue-500"
          />
        </div>
      )}

      {type === 'media' && (
        <div className="space-y-2">
          <input
            type="url"
            value={url}
            onChange={e => setUrl(e.target.value)}
            placeholder="Image or video URL"
            autoFocus
            required
            className="w-full border border-gray-300 rounded px-3 py-2
                       text-sm focus:outline-none focus:ring-2
                       focus:ring-blue-500"
          />
          <input
            type="text"
            value={caption}
            onChange={e => setCaption(e.target.value)}
            placeholder="Caption (optional)"
            className="w-full border border-gray-300 rounded px-3 py-2
                       text-sm focus:outline-none focus:ring-2
                       focus:ring-blue-500"
          />
        </div>
      )}

      <div className="flex gap-2">
        <button
          type="submit"
          disabled={adding || !isValid()}
          className="bg-blue-600 text-white px-4 py-2 rounded text-sm
                     font-medium hover:bg-blue-700 disabled:opacity-50
                     transition-colors"
        >
          {adding ? 'Adding...' : 'Add'}
        </button>
        <button
          type="button"
          onClick={() => { setOpen(false); setError(null) }}
          className="text-gray-500 hover:text-gray-700 px-3 py-2
                     text-sm transition-colors"
        >
          Cancel
        </button>
      </div>
    </form>
  )
}

// ── main editor ───────────────────────────────────────────────
export default function DocumentEditor({
  document,
  initialItems,
}: {
  document:     Document
  initialItems: DocumentItem[]
}) {
  const [items, setItems] = useState<DocumentItem[]>(initialItems)

  return (
    <div>
      {/* document header */}
      <div className="mb-6">
        <h1 className="text-3xl font-bold text-gray-900 mb-1">
          {document.title}
        </h1>
        {document.description && (
          <p className="text-gray-500">{document.description}</p>
        )}
      </div>

      {/* items */}
      <div className="space-y-4 mb-6">
        {items.length === 0 ? (
          <p className="text-gray-400 text-sm italic py-4">
            No content yet. Add something below.
          </p>
        ) : (
          items.map(item => (
            <div
              key={item.id}
              className="bg-white border rounded-lg p-4"
            >
              {/* type badge */}
              <div className="flex items-center gap-2 mb-2">
                <span className="text-xs text-gray-400 uppercase
                                 tracking-wide">
                  {item.type}
                </span>
              </div>
              {renderItem(item)}
            </div>
          ))
        )}
      </div>

      {/* add form */}
      <AddItemForm
        documentId={document.id}
        onAdd={item => setItems(prev => [...prev, item])}
      />
    </div>
  )
}