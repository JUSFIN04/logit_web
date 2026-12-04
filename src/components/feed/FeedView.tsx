'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import LikeButton from '@/components/engagement/LikeButton'
import FollowButton from '@/components/engagement/FollowButton'
import { TableCellView } from '@/components/documents/TableCell'
import { InvoiceStatusBadge, formatMoney, invoiceTotals } from '@/components/documents/Invoice'
import TagPicker from '@/components/tags/TagPicker'

type Profile = {
  id:           string
  username:     string
  display_name: string | null
  avatar_url:   string | null
}

type FeedDocument = {
  id:          string
  title:       string
  description: string | null
  preview:     string | null
  previews:    string[]
  previewItem: { type: string; content: Record<string, unknown> | null } | null
  visibility:  string
  created_at:  string
  updated_at:  string
  owner_id:    string
  profiles:    Profile
  folders:     { id: string; name: string } | null
  tags:        { tag_id: string; code: string; label: string; category: string; color: string | null; scope: string }[]
}

type FeedEvent = {
  id:          string
  event_kind:  string
  entity_kind: string
  entity_id:   string
  actor_id:    string
  created_at:  string
  payload:     Record<string, unknown>
  profiles:    Profile
}

type Tab = 'documents' | 'activity'
type FirstItemType =
  | 'text'
  | 'heading'
  | 'callout'
  | 'quote'
  | 'checklist'
  | 'code'
  | 'poll'

function buildFirstItemContent(type: FirstItemType, raw: string) {
  const value = raw.trim()
  switch (type) {
    case 'heading':
      return { text: value, level: '2' }
    case 'callout':
      return { text: value, kind: 'info' }
    case 'quote':
      return { text: value }
    case 'checklist':
      return {
        items: value
          .split('\n')
          .map(line => line.trim())
          .filter(Boolean)
          .map(text => ({ text, checked: false })),
      }
    case 'code':
      return { code: value, language: '' }
    case 'poll': {
      const lines = value
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean)
      const [question, ...options] = lines
      return {
        question: question || 'Your question',
        options: options.length > 0 ? options : ['Option A', 'Option B'],
        allow_multiple: false,
      }
    }
    case 'text':
    default:
      return { text: value }
  }
}

function Avatar({
  profile,
  size = 'md',
}: {
  profile: Profile
  size?:   'sm' | 'md'
}) {
  const dim = size === 'sm' ? 'w-7 h-7 text-xs' : 'w-9 h-9 text-sm'
  return (
    <div className={`
      ${dim} rounded-full bg-blue-100 text-blue-700 font-bold
      flex items-center justify-center shrink-0
    `}>
      {(profile.display_name || profile.username)[0]?.toUpperCase()}
    </div>
  )
}

function timeAgo(dateStr: string) {
  const diff = Date.now() - new Date(dateStr).getTime()
  const mins  = Math.floor(diff / 60000)
  const hours = Math.floor(diff / 3600000)
  const days  = Math.floor(diff / 86400000)
  if (mins  < 1)  return 'just now'
  if (mins  < 60) return `${mins}m ago`
  if (hours < 24) return `${hours}h ago`
  return `${days}d ago`
}

function DocumentCard({
  doc,
  currentUserId,
}: {
  doc:           FeedDocument
  currentUserId: string
}) {
  const isOwn = doc.owner_id === currentUserId
  const previewItem = doc.previewItem
  const previewItems = doc.description?.trim()
    ? [doc.description.trim()]
    : (doc.previews.length > 0
        ? doc.previews
        : (doc.preview?.trim() ? [doc.preview.trim()] : []))

  function normalizeUrl(raw: string) {
    const value = raw.trim()
    if (!value) return null
    if (/^https?:\/\//i.test(value)) return value
    return `https://${value}`
  }

  function getYouTubeEmbedUrl(raw: string) {
    const href = normalizeUrl(raw)
    if (!href) return null

    try {
      const parsed = new URL(href)
      const host = parsed.hostname.replace(/^www\./, '').toLowerCase()

      let id: string | null = null
      if (host === 'youtu.be') {
        id = parsed.pathname.split('/').filter(Boolean)[0] ?? null
      } else if (host === 'youtube.com' || host === 'm.youtube.com') {
        if (parsed.pathname === '/watch') {
          id = parsed.searchParams.get('v')
        } else if (parsed.pathname.startsWith('/shorts/')) {
          id = parsed.pathname.split('/').filter(Boolean)[1] ?? null
        } else if (parsed.pathname.startsWith('/embed/')) {
          id = parsed.pathname.split('/').filter(Boolean)[1] ?? null
        }
      }

      if (!id) return null
      return `https://www.youtube.com/embed/${id}`
    } catch {
      return null
    }
  }

  function renderUrlCard(rawUrl: string, label?: string | null) {
    const href = normalizeUrl(rawUrl)
    if (!href) return null

    const meta = (() => {
      try {
        const parsed = new URL(href)
        return {
          host: parsed.hostname.replace(/^www\./, ''),
          path: parsed.pathname === '/' ? '' : parsed.pathname,
        }
      } catch {
        return {
          host: null,
          path: '',
        }
      }
    })()

    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="mb-2 block border rounded-lg px-3 py-2 bg-gray-50 hover:border-blue-300 transition-colors"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-sm text-blue-700 font-medium line-clamp-1">
          🔗 {label?.trim() || meta.host || rawUrl}
        </p>
        {meta.host && (
          <p className="text-xs text-gray-500 line-clamp-1 mt-0.5">
            {meta.host}{meta.path}
          </p>
        )}
      </a>
    )
  }

  function renderSelectedPreview() {
    if (!previewItem) return null

    const { type, content } = previewItem
    if (!content) return null

    if (type === 'image') {
      const url = typeof content.url === 'string' ? content.url : null
      const caption = typeof content.caption === 'string' ? content.caption : null
      if (!url) return null
      return (
        <figure className="mb-2 border rounded-lg overflow-hidden bg-gray-50">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={caption ?? 'Selected feed preview'} className="w-full max-h-64 object-cover" />
          {caption && (
            <figcaption className="px-3 py-2 text-xs text-gray-500 border-t bg-white">
              {caption}
            </figcaption>
          )}
        </figure>
      )
    }

    if (type === 'video') {
      const url = typeof content.url === 'string' ? content.url : null
      const caption = typeof content.caption === 'string' ? content.caption : null
      if (!url) return null
      const youtubeEmbedUrl = getYouTubeEmbedUrl(url)

      if (youtubeEmbedUrl) {
        return (
          <figure className="mb-2 border rounded-lg overflow-hidden bg-gray-50">
            <div className="aspect-video w-full bg-black">
              <iframe
                src={youtubeEmbedUrl}
                title={caption || 'YouTube preview'}
                className="h-full w-full"
                loading="lazy"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
            </div>
            {caption && (
              <figcaption className="px-3 py-2 text-xs text-gray-500 border-t bg-white">
                {caption}
              </figcaption>
            )}
          </figure>
        )
      }

      return (
        <figure className="mb-2 border rounded-lg overflow-hidden bg-gray-50">
          <video controls preload="metadata" className="w-full max-h-64 bg-black">
            <source src={url} />
          </video>
          {caption && (
            <figcaption className="px-3 py-2 text-xs text-gray-500 border-t bg-white">
              {caption}
            </figcaption>
          )}
        </figure>
      )
    }

    if (type === 'link') {
      const url = typeof content.url === 'string' ? content.url : null
      const label = typeof content.label === 'string' ? content.label : null
      if (!url) return null

      const youtubeEmbedUrl = getYouTubeEmbedUrl(url)
      if (youtubeEmbedUrl) {
        return (
          <figure className="mb-2 border rounded-lg overflow-hidden bg-gray-50">
            <div className="aspect-video w-full bg-black">
              <iframe
                src={youtubeEmbedUrl}
                title={label || 'YouTube preview'}
                className="h-full w-full"
                loading="lazy"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
            </div>
            {label && (
              <figcaption className="px-3 py-2 text-xs text-gray-500 border-t bg-white">
                {label}
              </figcaption>
            )}
          </figure>
        )
      }

      return renderUrlCard(url, label)
    }

    if (typeof content.url === 'string' && content.url.trim()) {
      const url = content.url
      const label = typeof content.label === 'string' ? content.label : null
      const youtubeEmbedUrl = getYouTubeEmbedUrl(url)
      if (youtubeEmbedUrl) {
        return (
          <figure className="mb-2 border rounded-lg overflow-hidden bg-gray-50">
            <div className="aspect-video w-full bg-black">
              <iframe
                src={youtubeEmbedUrl}
                title={label || 'YouTube preview'}
                className="h-full w-full"
                loading="lazy"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
            </div>
            {label && (
              <figcaption className="px-3 py-2 text-xs text-gray-500 border-t bg-white">
                {label}
              </figcaption>
            )}
          </figure>
        )
      }

      return renderUrlCard(url, label)
    }

    if (type === 'table') {
      const headers = Array.isArray(content.headers) ? (content.headers as string[]) : []
      const rows = Array.isArray(content.rows) ? (content.rows as unknown[][]) : []
      if (headers.length === 0 && rows.length === 0) return null
      const shownRows = rows.slice(0, 5)
      return (
        <div className="mb-2 overflow-x-auto rounded-lg border">
          <table className="w-full text-xs">
            {headers.some(h => h) && (
              <thead className="bg-gray-50 border-b">
                <tr>
                  {headers.map((h, i) => (
                    <th key={i} className="text-left px-3 py-1.5 font-medium text-gray-700">{h}</th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody>
              {shownRows.map((row, ri) => (
                <tr key={ri} className="border-b last:border-0">
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-3 py-1.5 text-gray-600">
                      <TableCellView value={cell} compact />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > shownRows.length && (
            <p className="px-3 py-1 text-xs text-gray-600 border-t">
              +{rows.length - shownRows.length} more rows
            </p>
          )}
        </div>
      )
    }

    if (type === 'invoice') {
      const { total } = invoiceTotals(content)
      const number = typeof content.number === 'string' ? content.number : ''
      const billTo = typeof content.bill_to === 'string' ? content.bill_to.split('\n')[0] : ''
      return (
        <div className="mb-2 border rounded-lg px-3 py-2 bg-gray-50 flex items-center gap-3">
          <span className="text-sm text-gray-800 font-medium">
            🧾 Invoice{number && ` #${number}`}
          </span>
          {billTo && <span className="text-xs text-gray-500 truncate">→ {billTo}</span>}
          <span className="ml-auto text-sm font-semibold text-gray-900">
            {formatMoney(total, content.currency)}
          </span>
          <InvoiceStatusBadge status={content.status} />
        </div>
      )
    }

    if (type === 'poll') {
      const question = typeof content.question === 'string' ? content.question : null
      if (!question) return null
      return (
        <p className="mb-2 text-sm text-gray-600 line-clamp-2">
          🗳 {question}
        </p>
      )
    }

    const textLikeKeys = ['text', 'question', 'definition', 'note', 'caption', 'label', 'code']
    for (const key of textLikeKeys) {
      const value = content[key]
      if (typeof value === 'string' && value.trim()) {
        return (
          <p className="mb-2 text-sm text-gray-600 line-clamp-3 whitespace-pre-wrap">
            {value}
          </p>
        )
      }
    }

    return null
  }

  return (
    <div
      className="bg-white border rounded-xl p-5
                 hover:border-blue-300 hover:shadow-sm
                 transition-all group"
    >
      <div className="flex items-start gap-3">
        <Avatar profile={doc.profiles} />

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-sm font-medium text-gray-900">
              {doc.profiles.display_name || doc.profiles.username}
            </span>
            {isOwn && (
              <span className="text-xs bg-gray-100 text-gray-600
                               px-1.5 py-0.5 rounded">
                you
              </span>
            )}
            <span className="text-xs text-gray-600 ml-auto shrink-0">
              {timeAgo(doc.updated_at)}
            </span>
          </div>

          <Link href={`/documents/${doc.id}`} className="block">
            <h3 className="text-base font-semibold text-gray-900
                           group-hover:text-blue-700 transition-colors
                           truncate mb-1">
              {doc.title}
            </h3>
          </Link>

          {renderSelectedPreview()}

          {!previewItem && previewItems.length > 0 && (
            <div className="mb-2 max-h-24 overflow-y-auto pr-1 space-y-1">
              {previewItems.map((previewText, i) => (
                <p
                  key={`${doc.id}-preview-${i}`}
                  className="text-sm text-gray-500 line-clamp-2"
                >
                  {previewText}
                </p>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2 flex-wrap">
            {doc.folders && (
              <span className="text-xs text-gray-600 flex items-center gap-1">
                📁 {doc.folders.name}
              </span>
            )}
            <span className={`
              text-xs px-2 py-0.5 rounded-full border
              ${doc.visibility === 'public'
                ? 'bg-green-50 text-green-700 border-green-200'
                : doc.visibility === 'unlisted'
                  ? 'bg-yellow-50 text-yellow-700 border-yellow-200'
                  : 'bg-gray-50 text-gray-600 border-gray-200'}
            `}>
              {doc.visibility}
            </span>
          </div>

          {(isOwn || doc.tags.length > 0) && (
            <div className="mt-2">
              <TagPicker
                entityId={doc.id}
                entityKind="document"
                initialTags={doc.tags}
                editable={isOwn}
                localContexts={doc.folders
                  ? [{ id: doc.folders.id, kind: 'folder', label: `📁 ${doc.folders.name}` }]
                  : []}
                compact
              />
            </div>
          )}
        </div>
      </div>

      <div className="mt-3 pt-3 border-t border-gray-100 flex items-center gap-2">
        <LikeButton
          entityId={doc.id}
          entityKind="document"
          initialCount={0}
          initialReaction={null}
        />
        {!isOwn && (
          <FollowButton
            entityId={doc.id}
            entityKind="document"
            initialFollowing={false}
            initialCount={0}
          />
        )}
      </div>
    </div>
  )
}

function eventDescription(event: FeedEvent) {
  const name = event.profiles?.display_name || event.profiles?.username || 'Someone'
  switch (event.event_kind) {
    case 'created':
      return `${name} created a ${event.entity_kind}`
    case 'reaction_added':
      return `${name} reacted ${event.payload?.reaction ?? '👍'} to a ${event.entity_kind}`
    case 'follow_added':
      return `${name} started following a ${event.entity_kind}`
    case 'comment_added':
      return `${name} commented on a ${event.entity_kind}`
    default:
      return `${name} did something`
  }
}

function ActivityItem({ event }: { event: FeedEvent }) {
  const linkHref = event.entity_kind === 'document'
    ? `/documents/${event.entity_id}`
    : event.entity_kind === 'conversation'
      ? `/messages/${event.entity_id}`
      : null

  const content = (
    <div className="flex items-center gap-3 py-3 border-b last:border-0">
      <Avatar profile={event.profiles} size="sm" />
      <div className="flex-1 min-w-0">
        <p className="text-sm text-gray-700 truncate">
          {eventDescription(event)}
        </p>
        {typeof event.payload?.preview === 'string' && (
          <p className="text-xs text-gray-600 truncate mt-0.5">
            {event.payload.preview}
          </p>
        )}
      </div>
      <span className="text-xs text-gray-600 shrink-0">
        {timeAgo(event.created_at)}
      </span>
    </div>
  )

  if (linkHref) {
    return (
      <Link href={linkHref} className="hover:bg-gray-50 block
                                        px-2 -mx-2 rounded transition-colors">
        {content}
      </Link>
    )
  }

  return <div className="px-2 -mx-2">{content}</div>
}

export default function FeedView({
  documents,
  events,
  currentUserId,
}: {
  documents:     FeedDocument[]
  events:        FeedEvent[]
  currentUserId: string
}) {
  const [tab, setTab] = useState<Tab>('documents')
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [createTitle, setCreateTitle] = useState('')
  const [createDescription, setCreateDescription] = useState('')
  const [createContent, setCreateContent] = useState('')
  const [createItemType, setCreateItemType] = useState<FirstItemType>('text')
  const [createVisibility, setCreateVisibility] = useState('public')
  const router = useRouter()

  async function handleCreatePost(e: React.FormEvent) {
    e.preventDefault()
    if (!createTitle.trim()) return

    setCreating(true)
    setCreateError(null)

    const res = await fetch('/api/documents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: createTitle.trim(),
        description: createDescription.trim() || undefined,
        visibility: createVisibility,
      }),
    })

    const data = await res.json()
    if (!res.ok) {
      setCreateError(data.error || 'Failed to create post')
      setCreating(false)
      return
    }

    const documentId = typeof data?.id === 'string' ? data.id : null
    if (documentId && (createContent.trim() || createItemType === 'poll')) {
      const itemContent = buildFirstItemContent(createItemType, createContent)
      const contentRes = await fetch(`/api/documents/${documentId}/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: createItemType,
          content: itemContent,
        }),
      })

      if (!contentRes.ok) {
        const contentData = await contentRes.json()
        setCreateError(contentData.error || 'Post was created, but adding content failed')
        setCreating(false)
        return
      }
    }

    setCreating(false)
    setShowCreateModal(false)
    setCreateTitle('')
    setCreateDescription('')
    setCreateContent('')
    setCreateItemType('text')
    setCreateVisibility('public')
    setTab('documents')
    router.refresh()
  }

  return (
    <>
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center p-4"
          onClick={() => {
            if (!creating) {
              setShowCreateModal(false)
              setCreateError(null)
            }
          }}
        >
          <form
            onSubmit={handleCreatePost}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-xl border shadow-lg p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-gray-900">Create post</h2>
              <button
                type="button"
                onClick={() => {
                  if (!creating) {
                    setShowCreateModal(false)
                    setCreateError(null)
                  }
                }}
                className="text-gray-600 hover:text-gray-900 transition-colors"
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            {createError && (
              <p className="text-sm text-red-600">{createError}</p>
            )}

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Title
              </label>
              <input
                type="text"
                value={createTitle}
                onChange={(e) => setCreateTitle(e.target.value)}
                placeholder="Post title"
                autoFocus
                className="w-full border border-gray-300 rounded px-3 py-2 text-sm
                           focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Description
              </label>
              <textarea
                value={createDescription}
                onChange={(e) => setCreateDescription(e.target.value)}
                placeholder="Write a short preview..."
                rows={3}
                className="w-full border border-gray-300 rounded px-3 py-2 text-sm resize-none
                           focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                First item type
              </label>
              <select
                value={createItemType}
                onChange={(e) => setCreateItemType(e.target.value as FirstItemType)}
                className="w-full border border-gray-300 rounded px-3 py-2 text-sm
                           focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="text">Text</option>
                <option value="heading">Heading</option>
                <option value="callout">Callout</option>
                <option value="quote">Quote</option>
                <option value="checklist">Checklist (one item per line)</option>
                <option value="code">Code</option>
                <option value="poll">Poll (question first, options below)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Add content
              </label>
              <textarea
                value={createContent}
                onChange={(e) => setCreateContent(e.target.value)}
                placeholder={
                  createItemType === 'poll'
                    ? 'Question on first line, options on next lines...'
                    : createItemType === 'checklist'
                      ? 'One checklist item per line...'
                      : 'Write the first section of your post...'
                }
                rows={5}
                className="w-full border border-gray-300 rounded px-3 py-2 text-sm resize-none
                           focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Visibility
              </label>
              <select
                value={createVisibility}
                onChange={(e) => setCreateVisibility(e.target.value)}
                className="w-full border border-gray-300 rounded px-3 py-2 text-sm
                           focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="public">Public</option>
                <option value="unlisted">Unlisted</option>
                <option value="private">Private</option>
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  if (!creating) {
                    setShowCreateModal(false)
                    setCreateError(null)
                  }
                }}
                className="px-3 py-2 text-sm text-gray-600 hover:text-gray-800 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating || !createTitle.trim()}
                className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium
                           hover:bg-blue-700 disabled:opacity-50 transition-colors"
              >
                {creating ? 'Creating...' : 'Create post'}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="flex gap-6">

      {/* main feed */}
      <div className="flex-1 min-w-0">

        {/* tabs */}
        <div className="flex items-center justify-between mb-6 gap-3">
          <div className="flex gap-1 bg-gray-100 p-1 rounded-lg w-fit">
            {(['documents','activity'] as Tab[]).map(t => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`
                  px-4 py-1.5 rounded-md text-sm font-medium
                  transition-colors capitalize
                  ${tab === t
                    ? 'bg-white text-gray-900 shadow-sm'
                    : 'text-gray-600 hover:text-gray-900'}
                `}
              >
                {t === 'documents' ? '📄 Documents' : '⚡ Activity'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="shrink-0 bg-blue-600 text-white px-3 py-2 rounded-lg
                       text-sm font-medium hover:bg-blue-700 transition-colors"
          >
            + Create post
          </button>
        </div>

        {/* document feed */}
        {tab === 'documents' && (
          <div className="space-y-3">
            {documents.length === 0 ? (
              <div className="bg-white border rounded-xl p-12 text-center">
                <div className="text-4xl mb-3">📄</div>
                <p className="text-gray-500 text-sm">
                  No documents yet.
                </p>
                <Link
                  href="/dashboard"
                  className="mt-3 inline-block text-sm text-blue-600
                             hover:underline"
                >
                  Create your first document →
                </Link>
              </div>
            ) : (
              documents.map(doc => (
                <DocumentCard
                  key={doc.id}
                  doc={doc}
                  currentUserId={currentUserId}
                />
              ))
            )}
          </div>
        )}

        {/* activity feed */}
        {tab === 'activity' && (
          <div className="bg-white border rounded-xl p-4">
            {events.length === 0 ? (
              <p className="text-sm text-gray-600 text-center py-8">
                No activity yet.
              </p>
            ) : (
              events.map(event => (
                <ActivityItem key={event.id} event={event} />
              ))
            )}
          </div>
        )}
      </div>

      {/* sidebar */}
      <div className="hidden lg:block w-64 shrink-0 space-y-4">

        {/* quick links */}
        <div className="bg-white border rounded-xl p-4">
          <h3 className="text-xs font-semibold text-gray-500
                         uppercase tracking-wide mb-3">
            Quick links
          </h3>
          <div className="space-y-1">
            {[
              { href: '/dashboard?tab=posts', label: '🗂 My Posts' },
              { href: '/calendar',  label: '📅 Calendar' },
              { href: '/messages',  label: '💬 Messages' },
              { href: '/profile',   label: '👤 Profile' },
            ].map(link => (
              <Link
                key={link.href}
                href={link.href}
                className="block text-sm text-gray-600
                           hover:text-gray-900 hover:bg-gray-50
                           rounded px-2 py-1.5 transition-colors"
              >
                {link.label}
              </Link>
            ))}
          </div>
        </div>

        {/* stats */}
        <div className="bg-white border rounded-xl p-4">
          <h3 className="text-xs font-semibold text-gray-500
                         uppercase tracking-wide mb-3">
            Platform
          </h3>
          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-gray-500">Documents</span>
              <span className="font-medium text-gray-900">
                {documents.filter(d => d.owner_id === currentUserId).length}
              </span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-gray-500">Public</span>
              <span className="font-medium text-gray-900">
                {documents.filter(d =>
                  d.owner_id === currentUserId &&
                  d.visibility === 'public'
                ).length}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
    </>
  )
}