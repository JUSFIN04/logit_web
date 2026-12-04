'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import TagPicker from '@/components/tags/TagPicker'
import {
  CELL_TYPES, TableCellView, cellText, normalizeCell,
  type CellType, type TableCellValue,
} from './TableCell'
import {
  INVOICE_STATUSES, InvoiceView, defaultInvoiceContent, formatMoney, invoiceTotals,
  type InvoiceLineItem,
} from './Invoice'
import { ContractForm, ContractView, TimelineForm, TimelineView } from './StructuredBlocks'

export type DocumentItem = {
  id:        string
  type:      string
  content:   Record<string, unknown> | null
  order_key: string | null
  created_at: string
}

type Document = {
  id:          string
  title:       string
  visibility:  string
  description: string | null
}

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

// ── item renderers ────────────────────────────────────────────

function HeadingItem({ content }: { content: Record<string, unknown> | null }) {
  const text  = (content?.text as string) ?? ''
  const level = (content?.level as string) ?? '2'
  if (level === '1') return <h1 className="text-2xl font-bold text-gray-900">{text}</h1>
  if (level === '2') return <h2 className="text-xl font-semibold text-gray-900">{text}</h2>
  return <h3 className="text-lg font-medium text-gray-900">{text}</h3>
}

function TextItem({ content }: { content: Record<string, unknown> | null }) {
  return (
    <p className="text-gray-800 whitespace-pre-wrap leading-relaxed">
      {(content?.text as string) ?? ''}
    </p>
  )
}

function CalloutItem({ content }: { content: Record<string, unknown> | null }) {
  const kind = (content?.kind as string) ?? 'info'
  const styles: Record<string, string> = {
    info:    'bg-blue-50 border-blue-300 text-blue-900',
    warning: 'bg-yellow-50 border-yellow-300 text-yellow-900',
    tip:     'bg-green-50 border-green-300 text-green-900',
    danger:  'bg-red-50 border-red-300 text-red-900',
  }
  const icons: Record<string, string> = {
    info: 'ℹ️', warning: '⚠️', tip: '💡', danger: '🚨'
  }
  return (
    <div className={`border-l-4 rounded-r-lg p-4 ${styles[kind] ?? styles.info}`}>
      <span className="mr-2">{icons[kind]}</span>
      {(content?.text as string) ?? ''}
    </div>
  )
}

function QuoteItem({ content }: { content: Record<string, unknown> | null }) {
  const attribution = typeof content?.attribution === 'string'
    ? content.attribution
    : null

  return (
    <blockquote className="border-l-4 border-gray-300 pl-4 py-1 italic text-gray-700">
      <p>{(content?.text as string) ?? ''}</p>
      {attribution && (
        <cite className="text-sm text-gray-500 not-italic">
          — {attribution}
        </cite>
      )}
    </blockquote>
  )
}

function DividerItem() {
  return <hr className="border-gray-200" />
}

function ImageItem({ content }: { content: Record<string, unknown> | null }) {
  const url     = content?.url as string | undefined
  const caption = content?.caption as string | undefined
  const alt     = content?.alt as string | undefined
  if (!url) return <p className="text-gray-400 text-sm italic">No image URL</p>
  return (
    <figure>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={alt ?? caption ?? ''} className="max-w-full rounded-lg border" />
      {caption && <figcaption className="text-xs text-gray-400 mt-1">{caption}</figcaption>}
    </figure>
  )
}

function VideoItem({ content }: { content: Record<string, unknown> | null }) {
  const url     = content?.url as string | undefined
  const caption = content?.caption as string | undefined
  if (!url) return <p className="text-gray-400 text-sm italic">No video URL</p>

  const youtubeEmbedUrl = getYouTubeEmbedUrl(url)
  if (youtubeEmbedUrl) {
    return (
      <figure className="border rounded-lg overflow-hidden">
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
        {caption && <figcaption className="text-xs text-gray-400 mt-1 px-2 pb-2">{caption}</figcaption>}
      </figure>
    )
  }

  return (
    <figure>
      <video controls className="max-w-full rounded-lg border">
        <source src={url} />
      </video>
      {caption && <figcaption className="text-xs text-gray-400 mt-1">{caption}</figcaption>}
    </figure>
  )
}

function AudioItem({ content }: { content: Record<string, unknown> | null }) {
  const url     = content?.url as string | undefined
  const caption = content?.caption as string | undefined
  if (!url) return <p className="text-gray-400 text-sm italic">No audio URL</p>
  return (
    <figure>
      <audio controls className="w-full">
        <source src={url} />
      </audio>
      {caption && <figcaption className="text-xs text-gray-400 mt-1">{caption}</figcaption>}
    </figure>
  )
}

function FileItem({ content }: { content: Record<string, unknown> | null }) {
  const url      = content?.url as string | undefined
  const filename = content?.filename as string | undefined
  if (!url) return <p className="text-gray-400 text-sm italic">No file</p>

  const youtubeEmbedUrl = getYouTubeEmbedUrl(url)
  const href = normalizeUrl(url)
  const hostPath = (() => {
    if (!href) return url
    try {
      const parsed = new URL(href)
      const host = parsed.hostname.replace(/^www\./, '')
      const path = parsed.pathname === '/' ? '' : parsed.pathname
      return `${host}${path}`
    } catch {
      return url
    }
  })()

  if (youtubeEmbedUrl) {
    return (
      <figure className="border rounded-lg overflow-hidden">
        <div className="aspect-video w-full bg-black">
          <iframe
            src={youtubeEmbedUrl}
            title={filename || 'YouTube preview'}
            className="h-full w-full"
            loading="lazy"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        </div>
        <figcaption className="px-3 py-2 border-t bg-white">
          <a
            href={href ?? url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-blue-600 hover:underline"
          >
            {filename ?? 'Open source URL'}
          </a>
        </figcaption>
      </figure>
    )
  }

  if (!href) return <p className="text-gray-400 text-sm italic">No URL</p>

  return (
    <div className="space-y-2">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="block border rounded-lg p-3 hover:border-blue-300 hover:bg-blue-50 transition-colors group"
      >
        <p className="text-sm font-medium text-blue-700 group-hover:underline">
          📎 {filename || hostPath}
        </p>
        <p className="text-xs text-gray-400 mt-0.5 truncate">{href}</p>
      </a>

      <a href={href} download={filename}
         className="inline-flex items-center gap-2 text-blue-600
                    hover:text-blue-800 border border-blue-200
                    rounded-lg px-4 py-2 text-sm">
        Download file
      </a>
    </div>
  )
}

function LinkItem({ content }: { content: Record<string, unknown> | null }) {
  const url   = content?.url as string | undefined
  const label = content?.label as string | undefined
  const desc  = content?.description as string | undefined
  if (!url) return <p className="text-gray-400 text-sm italic">No URL</p>

  const youtubeEmbedUrl = getYouTubeEmbedUrl(url)
  if (youtubeEmbedUrl) {
    return (
      <figure className="border rounded-lg overflow-hidden">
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
        {(label || desc) && (
          <figcaption className="text-xs text-gray-500 mt-1 px-2 pb-2">
            {label || desc}
          </figcaption>
        )}
      </figure>
    )
  }

  const href = normalizeUrl(url)
  if (!href) return <p className="text-gray-400 text-sm italic">No URL</p>

  const hostPath = (() => {
    try {
      const parsed = new URL(href)
      const host = parsed.hostname.replace(/^www\./, '')
      const path = parsed.pathname === '/' ? '' : parsed.pathname
      return `${host}${path}`
    } catch {
      return url
    }
  })()

  return (
    <a href={href} target="_blank" rel="noopener noreferrer"
       className="block border rounded-lg p-3 hover:border-blue-300
                  hover:bg-blue-50 transition-colors group">
      <p className="text-sm font-medium text-blue-700 group-hover:underline">
        🔗 {label || hostPath}
      </p>
      {desc && <p className="text-xs text-gray-500 mt-0.5">{desc}</p>}
      <p className="text-xs text-gray-400 mt-0.5 truncate">{href}</p>
    </a>
  )
}

function CodeItem({ content }: { content: Record<string, unknown> | null }) {
  const code = content?.code as string | undefined
  const lang = content?.language as string | undefined
  return (
    <div className="rounded-lg overflow-hidden border">
      {lang && (
        <div className="bg-gray-800 text-gray-300 text-xs px-4 py-1.5">
          {lang}
        </div>
      )}
      <pre className="bg-gray-900 text-gray-100 p-4 overflow-x-auto text-sm">
        <code>{code ?? ''}</code>
      </pre>
    </div>
  )
}

function TableItem({ content }: { content: Record<string, unknown> | null }) {
  const headers = (content?.headers as string[]) ?? []
  const rows    = (content?.rows as TableCellValue[][]) ?? []
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        {headers.length > 0 && headers.some(h => h) && (
          <thead className="bg-gray-50 border-b">
            <tr>
              {headers.map((h, i) => (
                <th key={i} className="text-left px-4 py-2 font-medium
                                       text-gray-700">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((row, ri) => (
            <tr key={ri} className="border-b last:border-0 hover:bg-gray-50">
              {row.map((cell, ci) => (
                <td key={ci} className="px-4 py-2 text-gray-800 align-top">
                  <TableCellView value={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ChecklistItem({ content }: { content: Record<string, unknown> | null }) {
  type CheckItem = { text: string; checked: boolean }
  const [items, setItems] = useState<CheckItem[]>(
    (content?.items as CheckItem[]) ?? []
  )
  return (
    <div className="space-y-2">
      {items.map((item, i) => (
        <label key={i} className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={item.checked}
            onChange={e => {
              const next = [...items]
              next[i] = { ...next[i], checked: e.target.checked }
              setItems(next)
            }}
            className="w-4 h-4 rounded text-blue-600"
          />
          <span className={`text-sm ${item.checked
            ? 'line-through text-gray-400'
            : 'text-gray-800'}`}>
            {item.text}
          </span>
        </label>
      ))}
    </div>
  )
}

function PollItem({ content }: { content: Record<string, unknown> | null }) {
  const question = content?.question as string | undefined
  const options  = (content?.options as string[]) ?? []
  const multi    = (content?.allow_multiple as boolean) ?? false
  const [selected, setSelected] = useState<number[]>([])

  function toggle(i: number) {
    if (multi) {
      setSelected(prev =>
        prev.includes(i) ? prev.filter(x => x !== i) : [...prev, i]
      )
    } else {
      setSelected([i])
    }
  }

  return (
    <div className="border rounded-lg p-4 space-y-3">
      <p className="text-sm font-medium text-gray-900">🗳 {question}</p>
      <div className="space-y-2">
        {options.map((opt, i) => (
          <button
            key={i}
            onClick={() => toggle(i)}
            className={`w-full text-left px-4 py-2 rounded-lg
                        border text-sm transition-colors
                        ${selected.includes(i)
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-gray-700 border-gray-200 hover:border-blue-300'}`}
          >
            {opt}
          </button>
        ))}
      </div>
      {multi && (
        <p className="text-xs text-gray-400">Select all that apply</p>
      )}
    </div>
  )
}

function RatingItem({ content }: { content: Record<string, unknown> | null }) {
  const question = content?.question as string | undefined
  const max      = (content?.max as number) ?? 5
  const [current, setCurrent] = useState((content?.current as number) ?? 0)
  const [hover,   setHover]   = useState(0)

  return (
    <div className="space-y-2">
      {question && (
        <p className="text-sm font-medium text-gray-900">⭐ {question}</p>
      )}
      <div className="flex gap-1">
        {Array.from({ length: max }, (_, i) => i + 1).map(n => (
          <button
            key={n}
            onClick={() => setCurrent(n)}
            onMouseEnter={() => setHover(n)}
            onMouseLeave={() => setHover(0)}
            className={`text-2xl transition-transform hover:scale-110
                        ${n <= (hover || current)
                          ? 'text-yellow-400'
                          : 'text-gray-200'}`}
          >
            ★
          </button>
        ))}
        {current > 0 && (
          <span className="text-sm text-gray-500 ml-2 self-center">
            {current}/{max}
          </span>
        )}
      </div>
    </div>
  )
}

function VoteItem({ content }: { content: Record<string, unknown> | null }) {
  const question = content?.question as string | undefined
  type VoteOption = { label: string; votes: number }
  const [options, setOptions] = useState<VoteOption[]>(
    (content?.options as VoteOption[]) ?? []
  )
  const [voted, setVoted] = useState<number | null>(null)
  const total = options.reduce((s, o) => s + o.votes, 0)

  function vote(i: number) {
    if (voted !== null) return
    const next = [...options]
    next[i] = { ...next[i], votes: next[i].votes + 1 }
    setOptions(next)
    setVoted(i)
  }

  return (
    <div className="border rounded-lg p-4 space-y-3">
      <p className="text-sm font-medium text-gray-900">👍 {question}</p>
      <div className="space-y-2">
        {options.map((opt, i) => {
          const pct = total > 0 ? Math.round((opt.votes / total) * 100) : 0
          return (
            <button
              key={i}
              onClick={() => vote(i)}
              disabled={voted !== null}
              className={`w-full text-left rounded-lg border overflow-hidden
                          transition-colors
                          ${voted === i
                            ? 'border-blue-500'
                            : 'border-gray-200 hover:border-blue-300'}
                          ${voted !== null ? 'cursor-default' : 'cursor-pointer'}`}
            >
              <div className="relative px-4 py-2">
                {voted !== null && (
                  <div
                    className="absolute inset-0 bg-blue-50"
                    style={{ width: `${pct}%` }}
                  />
                )}
                <div className="relative flex justify-between text-sm">
                  <span className="text-gray-800">{opt.label}</span>
                  {voted !== null && (
                    <span className="text-gray-500">{pct}%</span>
                  )}
                </div>
              </div>
            </button>
          )
        })}
      </div>
      {voted !== null && (
        <p className="text-xs text-gray-400">{total} vote{total !== 1 ? 's' : ''}</p>
      )}
    </div>
  )
}

function CitationItem({ content }: { content: Record<string, unknown> | null }) {
  const url = typeof content?.url === 'string' ? content.url : null
  const note = typeof content?.note === 'string' ? content.note : null
  const source = typeof content?.source === 'string' ? content.source : ''

  const youtubeEmbedUrl = url ? getYouTubeEmbedUrl(url) : null
  const href = url ? normalizeUrl(url) : null
  const hostPath = (() => {
    if (!href) return url
    try {
      const parsed = new URL(href)
      const host = parsed.hostname.replace(/^www\./, '')
      const path = parsed.pathname === '/' ? '' : parsed.pathname
      return `${host}${path}`
    } catch {
      return url
    }
  })()

  return (
    <div className="border-l-2 border-gray-300 pl-3 py-1 text-sm">
      <p className="font-medium text-gray-800">
        📚 {source}
      </p>
      {youtubeEmbedUrl && (
        <div className="mt-2 border rounded-lg overflow-hidden">
          <div className="aspect-video w-full bg-black">
            <iframe
              src={youtubeEmbedUrl}
              title={source || 'Citation video'}
              className="h-full w-full"
              loading="lazy"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
            />
          </div>
        </div>
      )}
      {!youtubeEmbedUrl && href && (
        <a href={href} target="_blank" rel="noopener noreferrer"
           className="text-xs text-blue-600 hover:underline break-all">
          {hostPath || href}
        </a>
      )}
      {note && (
        <p className="text-xs text-gray-500 mt-0.5">{note}</p>
      )}
    </div>
  )
}

function GlossaryItem({ content }: { content: Record<string, unknown> | null }) {
  return (
    <div className="border rounded-lg p-3">
      <dt className="text-sm font-semibold text-gray-900">
        📖 {content?.term as string}
      </dt>
      <dd className="text-sm text-gray-600 mt-1">
        {content?.definition as string}
      </dd>
    </div>
  )
}

function CountdownItem({ content }: { content: Record<string, unknown> | null }) {
  const target = content?.target_date
    ? new Date(content.target_date as string)
    : null
  const label  = content?.label as string | undefined
  const [now] = useState(new Date())

  if (!target) return <p className="text-gray-400 text-sm">No target date set</p>

  const diff = target.getTime() - now.getTime()
  const days  = Math.floor(diff / 86400000)
  const hours = Math.floor((diff % 86400000) / 3600000)

  return (
    <div className="border rounded-lg p-4 text-center">
      <p className="text-xs text-gray-500 mb-1">{label ?? 'Countdown'}</p>
      {diff > 0 ? (
        <div className="flex justify-center gap-4">
          <div>
            <p className="text-3xl font-bold text-gray-900">{days}</p>
            <p className="text-xs text-gray-400">days</p>
          </div>
          <div>
            <p className="text-3xl font-bold text-gray-900">{hours}</p>
            <p className="text-xs text-gray-400">hours</p>
          </div>
        </div>
      ) : (
        <p className="text-lg font-bold text-green-600">🎉 Time&apos;s up!</p>
      )}
      <p className="text-xs text-gray-400 mt-2">
        {target.toLocaleDateString()}
      </p>
    </div>
  )
}

function RecurringMarkerItem({ content }: { content: Record<string, unknown> | null }) {
  const rrule = typeof content?.rrule === 'string' ? content.rrule : null

  return (
    <div className="flex items-center gap-2 text-sm text-gray-500
                    border border-dashed border-gray-300 rounded-lg
                    px-4 py-2">
      <span>🔁</span>
      <span>{content?.label as string ?? 'Recurring'}</span>
      {rrule && (
        <code className="text-xs bg-gray-100 px-2 py-0.5 rounded ml-auto">
          {rrule}
        </code>
      )}
    </div>
  )
}

function CalendarEventItem({ content }: { content: Record<string, unknown> | null }) {
  const startsAt = content?.starts_at ? String(content.starts_at) : null
  const endsAt = content?.ends_at ? String(content.ends_at) : null
  const location = content?.location ? String(content.location) : null

  return (
    <div className="border border-blue-200 rounded-lg p-3 bg-blue-50">
      <p className="text-sm font-medium text-blue-900">
        🗓 {content?.title as string}
      </p>
      {startsAt && (
        <p className="text-xs text-blue-700 mt-0.5">
          {new Date(startsAt).toLocaleString()}
          {endsAt && ` → ${new Date(endsAt).toLocaleTimeString()}`}
        </p>
      )}
      {location && (
        <p className="text-xs text-blue-600 mt-0.5">
          📍 {location}
        </p>
      )}
    </div>
  )
}

export function renderItem(item: DocumentItem) {
  const c = item.content
  switch (item.type) {
    case 'heading':          return <HeadingItem content={c} />
    case 'text':             return <TextItem content={c} />
    case 'callout':          return <CalloutItem content={c} />
    case 'quote':            return <QuoteItem content={c} />
    case 'divider':          return <DividerItem />
    case 'image':            return <ImageItem content={c} />
    case 'video':            return <VideoItem content={c} />
    case 'audio':            return <AudioItem content={c} />
    case 'file':             return <FileItem content={c} />
    case 'link':             return <LinkItem content={c} />
    case 'code':             return <CodeItem content={c} />
    case 'table':            return <TableItem content={c} />
    case 'invoice':          return <InvoiceView content={c} />
    case 'timeline':         return <TimelineView content={c} />
    case 'contract':         return <ContractView content={c} />
    case 'checklist':        return <ChecklistItem content={c} />
    case 'poll':             return <PollItem content={c} />
    case 'rating':           return <RatingItem content={c} />
    case 'vote':             return <VoteItem content={c} />
    case 'citation':         return <CitationItem content={c} />
    case 'glossary_term':    return <GlossaryItem content={c} />
    case 'countdown':        return <CountdownItem content={c} />
    case 'recurring_marker': return <RecurringMarkerItem content={c} />
    case 'calendar_item':    return <CalendarEventItem content={c} />
    default:
      return (
        <p className="text-xs text-gray-400 italic">
          [{item.type}]
        </p>
      )
  }
}

// ── add item form ─────────────────────────────────────────────

const ITEM_CATEGORIES = [
  {
    label: 'Content',
    items: [
      { type: 'text',     label: '📝 Text' },
      { type: 'heading',  label: '🔤 Heading' },
      { type: 'callout',  label: '💬 Callout' },
      { type: 'quote',    label: '❝  Quote' },
      { type: 'divider',  label: '─  Divider' },
    ],
  },
  {
    label: 'Media',
    items: [
      { type: 'image',  label: '🖼  Image' },
      { type: 'video',  label: '🎬 Video' },
      { type: 'audio',  label: '🎵 Audio' },
      { type: 'link',   label: '🔗 Link' },
      { type: 'code',   label: '💻 Code' },
    ],
  },
  {
    label: 'Data',
    items: [
      { type: 'table',     label: '📊 Table' },
      { type: 'checklist', label: '✅ Checklist' },
      { type: 'invoice',   label: '🧾 Invoice' },
      { type: 'contract',  label: '📄 Contract draft' },
    ],
  },
  {
    label: 'Interactive',
    items: [
      { type: 'poll',   label: '🗳  Poll' },
      { type: 'vote',   label: '👍 Vote' },
      { type: 'rating', label: '⭐ Rating' },
    ],
  },
  {
    label: 'Reference',
    items: [
      { type: 'citation',      label: '📚 Citation' },
      { type: 'glossary_term', label: '📖 Glossary' },
    ],
  },
  {
    label: 'Time',
    items: [
      { type: 'calendar_item',    label: '🗓  Event' },
      { type: 'timeline',         label: '🗓  Timeline' },
      { type: 'countdown',        label: '⏳ Countdown' },
      { type: 'recurring_marker', label: '🔁 Recurring' },
    ],
  },
]

function buildDefaultContent(type: string): Record<string, unknown> {
  switch (type) {
    case 'heading':       return { text: '', level: '2' }
    case 'callout':       return { text: '', kind: 'info' }
    case 'quote':         return { text: '', attribution: '' }
    case 'divider':       return {}
    case 'image':         return { url: '', caption: '' }
    case 'video':         return { url: '', caption: '' }
    case 'audio':         return { url: '', caption: '' }
    case 'file':          return { url: '', filename: '' }
    case 'link':          return { url: '', label: '' }
    case 'code':          return { code: '', language: '' }
    case 'table':         return { headers: ['Column 1','Column 2'], rows: [['','']] }
    case 'checklist':     return { items: [{ text: 'Item 1', checked: false }] }
    case 'invoice':       return defaultInvoiceContent()
    case 'timeline':      return { title: '', events: [] }
    case 'contract':      return { title: '', parties: '', terms: '', signers: [] }
    case 'poll':          return { question: '', options: ['Option A','Option B'], allow_multiple: false }
    case 'vote':          return { question: '', options: [{ label: 'Yes', votes: 0 }, { label: 'No', votes: 0 }] }
    case 'rating':        return { question: '', max: 5, current: 0 }
    case 'citation':      return { source: '', url: '', note: '' }
    case 'glossary_term': return { term: '', definition: '' }
    case 'calendar_item': return { title: '', starts_at: '', ends_at: '', location: '' }
    case 'countdown':     return { target_date: '', label: '' }
    case 'recurring_marker': return { rrule: 'FREQ=WEEKLY', label: 'Weekly' }
    default:              return { text: '' }
  }
}

function CellEditor({
  value,
  onChange,
}: {
  value:    unknown
  onChange: (v: TableCellValue) => void
}) {
  const cell = normalizeCell(value)
  const cls = `w-full min-w-28 border border-gray-200 rounded px-2 py-1
               text-sm focus:outline-none focus:ring-2 focus:ring-blue-500`

  return (
    <div className="space-y-1">
      <select
        value={cell.type}
        onChange={e => {
          const type = e.target.value as CellType
          onChange(type === 'text'
            ? cellText(cell)
            : { type, url: cell.url ?? '', label: cell.label ?? '' })
        }}
        className="w-full text-xs border border-gray-200 rounded px-1 py-0.5 text-gray-500 bg-gray-50"
      >
        {CELL_TYPES.map(t => <option key={t.type} value={t.type}>{t.label}</option>)}
      </select>
      {cell.type === 'text' ? (
        <input type="text" value={cell.text ?? ''}
          onChange={e => onChange(e.target.value)} className={cls} />
      ) : (
        <>
          <input type="url" placeholder="https://..." value={cell.url ?? ''}
            onChange={e => onChange({ ...cell, url: e.target.value })} className={cls} />
          <input type="text" placeholder="Label (optional)" value={cell.label ?? ''}
            onChange={e => onChange({ ...cell, label: e.target.value })} className={cls} />
        </>
      )}
    </div>
  )
}

function ItemForm({
  type,
  content,
  onChange,
}: {
  type:     string
  content:  Record<string, unknown>
  onChange: (c: Record<string, unknown>) => void
}) {
  function set(key: string, value: unknown) {
    onChange({ ...content, [key]: value })
  }

  const inputCls = `w-full border border-gray-300 rounded px-3 py-2
                    text-sm focus:outline-none focus:ring-2 focus:ring-blue-500`

  switch (type) {
    case 'timeline':
      return <TimelineForm content={content} onChange={onChange} />
    case 'contract':
      return <ContractForm content={content} onChange={onChange} />
    case 'text':
      return (
        <textarea
          value={content.text as string ?? ''}
          onChange={e => set('text', e.target.value)}
          placeholder="Write something..."
          rows={4}
          autoFocus
          className={inputCls + ' resize-none'}
        />
      )

    case 'heading':
      return (
        <div className="space-y-2">
          <input type="text" placeholder="Heading text"
            value={content.text as string ?? ''}
            onChange={e => set('text', e.target.value)}
            autoFocus className={inputCls} />
          <select value={content.level as string ?? '2'}
            onChange={e => set('level', e.target.value)} className={inputCls}>
            <option value="1">H1 — Large</option>
            <option value="2">H2 — Medium</option>
            <option value="3">H3 — Small</option>
          </select>
        </div>
      )

    case 'callout':
      return (
        <div className="space-y-2">
          <select value={content.kind as string ?? 'info'}
            onChange={e => set('kind', e.target.value)} className={inputCls}>
            <option value="info">ℹ️ Info</option>
            <option value="tip">💡 Tip</option>
            <option value="warning">⚠️ Warning</option>
            <option value="danger">🚨 Danger</option>
          </select>
          <textarea placeholder="Callout text"
            value={content.text as string ?? ''}
            onChange={e => set('text', e.target.value)}
            rows={2} autoFocus className={inputCls + ' resize-none'} />
        </div>
      )

    case 'quote':
      return (
        <div className="space-y-2">
          <textarea placeholder="Quote text"
            value={content.text as string ?? ''}
            onChange={e => set('text', e.target.value)}
            rows={3} autoFocus className={inputCls + ' resize-none'} />
          <input type="text" placeholder="Attribution (optional)"
            value={content.attribution as string ?? ''}
            onChange={e => set('attribution', e.target.value)} className={inputCls} />
        </div>
      )

    case 'image':
    case 'video':
    case 'audio':
      return (
        <div className="space-y-2">
          <input type="url" placeholder="URL" autoFocus
            value={content.url as string ?? ''}
            onChange={e => set('url', e.target.value)} className={inputCls} />
          <input type="text" placeholder="Caption (optional)"
            value={content.caption as string ?? ''}
            onChange={e => set('caption', e.target.value)} className={inputCls} />
        </div>
      )

    case 'file':
      return (
        <div className="space-y-2">
          <input type="url" placeholder="File URL" autoFocus
            value={content.url as string ?? ''}
            onChange={e => set('url', e.target.value)} className={inputCls} />
          <input type="text" placeholder="Filename"
            value={content.filename as string ?? ''}
            onChange={e => set('filename', e.target.value)} className={inputCls} />
        </div>
      )

    case 'link':
      return (
        <div className="space-y-2">
          <input type="url" placeholder="https://..." autoFocus
            value={content.url as string ?? ''}
            onChange={e => set('url', e.target.value)} className={inputCls} />
          <input type="text" placeholder="Label (optional)"
            value={content.label as string ?? ''}
            onChange={e => set('label', e.target.value)} className={inputCls} />
        </div>
      )

    case 'code':
      return (
        <div className="space-y-2">
          <input type="text" placeholder="Language (e.g. python)"
            value={content.language as string ?? ''}
            onChange={e => set('language', e.target.value)} className={inputCls} />
          <textarea placeholder="Code..."
            value={content.code as string ?? ''}
            onChange={e => set('code', e.target.value)}
            rows={6} autoFocus className={inputCls + ' resize-none font-mono text-xs'} />
        </div>
      )

    case 'table': {
      const headers = (content.headers as string[]) ?? []
      const rows    = (content.rows as TableCellValue[][]) ?? []
      const cols    = Math.max(headers.length, 1)
      const cellCls = `w-full min-w-24 border border-gray-200 rounded px-2 py-1
                       text-sm focus:outline-none focus:ring-2 focus:ring-blue-500`
      const iconBtn = 'text-gray-400 hover:text-red-600 text-xs px-1'

      const update = (h: string[], r: TableCellValue[][]) =>
        onChange({ ...content, headers: h, rows: r })

      return (
        <div className="space-y-2">
          <div className="overflow-x-auto">
            <table className="text-sm">
              <thead>
                <tr>
                  {headers.map((h, ci) => (
                    <th key={ci} className="p-1 align-bottom">
                      <div className="flex items-center gap-1">
                        <input type="text" value={h} placeholder={`Column ${ci + 1}`}
                          autoFocus={ci === 0}
                          onChange={e => {
                            const next = [...headers]
                            next[ci] = e.target.value
                            update(next, rows)
                          }}
                          className={cellCls + ' font-medium bg-gray-50'} />
                        {cols > 1 && (
                          <button type="button" title="Remove column" className={iconBtn}
                            onClick={() => update(
                              headers.filter((_, i) => i !== ci),
                              rows.map(r => r.filter((_, i) => i !== ci)),
                            )}>
                            ✕
                          </button>
                        )}
                      </div>
                    </th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row, ri) => (
                  <tr key={ri}>
                    {headers.map((_, ci) => (
                      <td key={ci} className="p-1 align-top">
                        <CellEditor value={row[ci]}
                          onChange={v => {
                            const next = rows.map(r => [...r])
                            next[ri][ci] = v
                            update(headers, next)
                          }} />
                      </td>
                    ))}
                    <td className="p-1">
                      <button type="button" title="Remove row" className={iconBtn}
                        onClick={() => update(headers, rows.filter((_, i) => i !== ri))}>
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex gap-3">
            <button type="button"
              onClick={() => update(headers, [...rows, Array(headers.length).fill('')])}
              className="text-xs text-blue-600 hover:underline">
              + Add row
            </button>
            <button type="button"
              onClick={() => update(
                [...headers, `Column ${headers.length + 1}`],
                rows.map(r => [...r, '']),
              )}
              className="text-xs text-blue-600 hover:underline">
              + Add column
            </button>
          </div>
        </div>
      )
    }

    case 'invoice': {
      const lines = Array.isArray(content.line_items)
        ? (content.line_items as InvoiceLineItem[])
        : []
      const { subtotal, tax, total } = invoiceTotals(content)
      const setLine = (i: number, patch: Partial<InvoiceLineItem>) =>
        set('line_items', lines.map((l, idx) => (idx === i ? { ...l, ...patch } : l)))
      const numVal = (e: React.ChangeEvent<HTMLInputElement>) =>
        Number.isNaN(e.target.valueAsNumber) ? 0 : e.target.valueAsNumber
      const label = 'block text-xs font-medium text-gray-500 mb-1'

      return (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <label><span className={label}>Invoice #</span>
              <input type="text" autoFocus value={content.number as string ?? ''}
                onChange={e => set('number', e.target.value)} className={inputCls} />
            </label>
            <label><span className={label}>Status</span>
              <select value={content.status as string ?? 'draft'}
                onChange={e => set('status', e.target.value)} className={inputCls + ' capitalize'}>
                {INVOICE_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label><span className={label}>Issued</span>
              <input type="date" value={content.issued_at as string ?? ''}
                onChange={e => set('issued_at', e.target.value)} className={inputCls} />
            </label>
            <label><span className={label}>Due</span>
              <input type="date" value={content.due_at as string ?? ''}
                onChange={e => set('due_at', e.target.value)} className={inputCls} />
            </label>
            <label><span className={label}>From</span>
              <textarea rows={2} value={content.from as string ?? ''}
                onChange={e => set('from', e.target.value)} className={inputCls + ' resize-none'} />
            </label>
            <label><span className={label}>Bill to</span>
              <textarea rows={2} value={content.bill_to as string ?? ''}
                onChange={e => set('bill_to', e.target.value)} className={inputCls + ' resize-none'} />
            </label>
            <label><span className={label}>Currency</span>
              <input type="text" maxLength={3} placeholder="USD" value={content.currency as string ?? 'USD'}
                onChange={e => set('currency', e.target.value.toUpperCase())} className={inputCls} />
            </label>
            <label><span className={label}>Tax rate (%)</span>
              <input type="number" min={0} step="0.01" value={content.tax_rate as number ?? 0}
                onChange={e => set('tax_rate', numVal(e))} className={inputCls} />
            </label>
          </div>

          <div>
            <span className={label}>Line items</span>
            <div className="space-y-1.5">
              {lines.map((l, i) => (
                <div key={i} className="flex gap-1.5 items-center">
                  <input type="text" placeholder="Description" value={l.description ?? ''}
                    onChange={e => setLine(i, { description: e.target.value })}
                    className={inputCls + ' flex-1'} />
                  <input type="number" min={0} step="any" title="Quantity" value={l.quantity ?? 0}
                    onChange={e => setLine(i, { quantity: numVal(e) })}
                    className={inputCls + ' w-20!'} />
                  <input type="number" min={0} step="0.01" title="Unit price" value={l.unit_price ?? 0}
                    onChange={e => setLine(i, { unit_price: numVal(e) })}
                    className={inputCls + ' w-28!'} />
                  <button type="button" title="Remove line"
                    onClick={() => set('line_items', lines.filter((_, idx) => idx !== i))}
                    className="text-gray-400 hover:text-red-600 text-xs px-1">
                    ✕
                  </button>
                </div>
              ))}
            </div>
            <button type="button"
              onClick={() => set('line_items', [...lines, { description: '', quantity: 1, unit_price: 0 }])}
              className="mt-1.5 text-xs text-blue-600 hover:underline">
              + Add line
            </button>
          </div>

          <div className="text-sm text-right text-gray-600 space-y-0.5">
            <p>Subtotal: {formatMoney(subtotal, content.currency)}</p>
            {tax > 0 && <p>Tax: {formatMoney(tax, content.currency)}</p>}
            <p className="font-semibold text-gray-900">Total: {formatMoney(total, content.currency)}</p>
          </div>

          <label><span className={label}>Notes</span>
            <textarea rows={2} placeholder="Payment terms, bank details..." value={content.notes as string ?? ''}
              onChange={e => set('notes', e.target.value)} className={inputCls + ' resize-none'} />
          </label>
        </div>
      )
    }

    case 'poll':
      return (
        <div className="space-y-2">
          <input type="text" placeholder="Question" autoFocus
            value={content.question as string ?? ''}
            onChange={e => set('question', e.target.value)} className={inputCls} />
          {((content.options as string[]) ?? []).map((opt, i) => (
            <input key={i} type="text" placeholder={`Option ${i + 1}`}
              value={opt}
              onChange={e => {
                const opts = [...(content.options as string[])]
                opts[i] = e.target.value
                set('options', opts)
              }} className={inputCls} />
          ))}
          <button type="button"
            onClick={() => set('options', [...(content.options as string[] ?? []), ''])}
            className="text-xs text-blue-600 hover:underline">
            + Add option
          </button>
        </div>
      )

    case 'rating':
      return (
        <div className="space-y-2">
          <input type="text" placeholder="Question" autoFocus
            value={content.question as string ?? ''}
            onChange={e => set('question', e.target.value)} className={inputCls} />
          <input type="number" placeholder="Max stars" min={1} max={10}
            value={content.max as number ?? 5}
            onChange={e => set('max', parseInt(e.target.value))} className={inputCls} />
        </div>
      )

    case 'citation':
      return (
        <div className="space-y-2">
          <input type="text" placeholder="Source name" autoFocus
            value={content.source as string ?? ''}
            onChange={e => set('source', e.target.value)} className={inputCls} />
          <input type="url" placeholder="URL (optional)"
            value={content.url as string ?? ''}
            onChange={e => set('url', e.target.value)} className={inputCls} />
          <input type="text" placeholder="Note (optional)"
            value={content.note as string ?? ''}
            onChange={e => set('note', e.target.value)} className={inputCls} />
        </div>
      )

    case 'glossary_term':
      return (
        <div className="space-y-2">
          <input type="text" placeholder="Term" autoFocus
            value={content.term as string ?? ''}
            onChange={e => set('term', e.target.value)} className={inputCls} />
          <textarea placeholder="Definition"
            value={content.definition as string ?? ''}
            onChange={e => set('definition', e.target.value)}
            rows={2} className={inputCls + ' resize-none'} />
        </div>
      )

    case 'calendar_item':
      return (
        <div className="space-y-2">
          <input type="text" placeholder="Event title" autoFocus
            value={content.title as string ?? ''}
            onChange={e => set('title', e.target.value)} className={inputCls} />
          <input type="datetime-local"
            value={content.starts_at as string ?? ''}
            onChange={e => set('starts_at', e.target.value)} className={inputCls} />
          <input type="datetime-local"
            value={content.ends_at as string ?? ''}
            onChange={e => set('ends_at', e.target.value)} className={inputCls} />
          <input type="text" placeholder="Location (optional)"
            value={content.location as string ?? ''}
            onChange={e => set('location', e.target.value)} className={inputCls} />
        </div>
      )

    case 'countdown':
      return (
        <div className="space-y-2">
          <input type="text" placeholder="Label" autoFocus
            value={content.label as string ?? ''}
            onChange={e => set('label', e.target.value)} className={inputCls} />
          <input type="datetime-local"
            value={content.target_date as string ?? ''}
            onChange={e => set('target_date', e.target.value)} className={inputCls} />
        </div>
      )

    case 'recurring_marker':
      return (
        <div className="space-y-2">
          <input type="text" placeholder="Label" autoFocus
            value={content.label as string ?? ''}
            onChange={e => set('label', e.target.value)} className={inputCls} />
          <select value={content.rrule as string ?? 'FREQ=WEEKLY'}
            onChange={e => set('rrule', e.target.value)} className={inputCls}>
            <option value="FREQ=DAILY">Daily</option>
            <option value="FREQ=WEEKLY">Weekly</option>
            <option value="FREQ=MONTHLY">Monthly</option>
            <option value="FREQ=WEEKLY;BYDAY=MO">Every Monday</option>
            <option value="FREQ=WEEKLY;BYDAY=MO,WE,FR">Mon / Wed / Fri</option>
          </select>
        </div>
      )

    default:
      return (
        <textarea value={content.text as string ?? ''}
          onChange={e => set('text', e.target.value)}
          rows={3} autoFocus className={inputCls + ' resize-none'} />
      )
  }
}

function AddItemForm({
  documentId,
  onAdd,
}: {
  documentId: string
  onAdd:      (item: DocumentItem) => void
}) {
  const [open,    setOpen]    = useState(false)
  const [type,    setType]    = useState('text')
  const [content, setContent] = useState<Record<string, unknown>>({ text: '' })
  const [adding,  setAdding]  = useState(false)
  const [error,   setError]   = useState<string | null>(null)
  const [showFallbackToast, setShowFallbackToast] = useState(false)

  function selectType(t: string) {
    setType(t)
    setContent(buildDefaultContent(t))
  }

  function isValid() {
    if (type === 'divider') return true
    if (content.url    !== undefined) return !!(content.url as string).trim()
    if (content.text   !== undefined) return !!(content.text as string).trim()
    if (content.title  !== undefined) return !!(content.title as string).trim()
    if (content.term   !== undefined) return !!(content.term as string).trim()
    if (content.source !== undefined) return !!(content.source as string).trim()
    if (content.question !== undefined) return !!(content.question as string).trim()
    return true
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault()
    setAdding(true)
    setError(null)

    const res = await fetch(`/api/documents/${documentId}/items`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ type, content }),
    })

    const data = await res.json()
    if (!res.ok) {
      setError(data.error || 'Failed to add item')
      setAdding(false)
      return
    }

    const isApiItemShape = (
      data &&
      typeof data === 'object' &&
      typeof (data as { id?: unknown }).id === 'string' &&
      typeof (data as { type?: unknown }).type === 'string'
    )
    const addedItem: DocumentItem = isApiItemShape
      ? (data as DocumentItem)
      : {
          id: crypto.randomUUID(),
          type,
          content,
          order_key: null,
          created_at: new Date().toISOString(),
        }

    if (!isApiItemShape) {
      setShowFallbackToast(true)
      setTimeout(() => setShowFallbackToast(false), 2500)
    }

    onAdd(addedItem)
    setContent(buildDefaultContent(type))
    setOpen(false)
    setAdding(false)
  }

  if (!open) {
    return (
      <>
        {showFallbackToast && (
          <div className="fixed bottom-4 right-4 z-50 bg-amber-50 border border-amber-200 text-amber-800 text-xs px-3 py-2 rounded-lg shadow-sm">
            API returned unexpected item shape. Used local fallback.
          </div>
        )}
        <button
          onClick={() => setOpen(true)}
          className="w-full border-2 border-dashed border-gray-200
                     rounded-xl py-5 text-sm text-gray-400
                     hover:border-blue-300 hover:text-blue-500
                     transition-colors"
        >
          + Add content block
        </button>
      </>
    )
  }

  return (
    <>
      {showFallbackToast && (
        <div className="fixed bottom-4 right-4 z-50 bg-amber-50 border border-amber-200 text-amber-800 text-xs px-3 py-2 rounded-lg shadow-sm">
          API returned unexpected item shape. Used local fallback.
        </div>
      )}
      <form onSubmit={handleAdd}
            className="bg-white border rounded-xl p-5 space-y-4">
        {error && <p className="text-red-600 text-sm">{error}</p>}

      {/* type picker */}
      <div className="space-y-3">
        {ITEM_CATEGORIES.map(cat => (
          <div key={cat.label}>
            <p className="text-xs font-semibold text-gray-400
                          uppercase tracking-wide mb-1.5">
              {cat.label}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {cat.items.map(item => (
                <button
                  key={item.type}
                  type="button"
                  onClick={() => selectType(item.type)}
                  className={`
                    px-3 py-1.5 rounded-lg text-xs font-medium border
                    transition-colors
                    ${type === item.type
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-gray-600 border-gray-200 hover:border-blue-300'}
                  `}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="border-t pt-4">
        <ItemForm type={type} content={content} onChange={setContent} />
      </div>

        <div className="flex gap-2">
          <button
            type="submit"
            disabled={adding || !isValid()}
            className="bg-blue-600 text-white px-4 py-2 rounded-lg
                       text-sm font-medium hover:bg-blue-700
                       disabled:opacity-50 transition-colors"
          >
            {adding ? 'Adding...' : 'Add block'}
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
    </>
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
  const [documentTitle, setDocumentTitle] = useState(document.title)
  const [documentDescription, setDocumentDescription] = useState(document.description ?? '')
  const [isEditingDocumentDetails, setIsEditingDocumentDetails] = useState(false)
  const [savingDocument, setSavingDocument] = useState(false)
  const [documentError, setDocumentError] = useState<string | null>(null)
  const [editingItemId, setEditingItemId] = useState<string | null>(null)
  const [editingType, setEditingType] = useState('text')
  const [editingContent, setEditingContent] = useState<Record<string, unknown>>({ text: '' })
  const [savingItemId, setSavingItemId] = useState<string | null>(null)
  const [deletingItemId, setDeletingItemId] = useState<string | null>(null)
  const [movingItemId, setMovingItemId] = useState<string | null>(null)
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null)
  const [selectingPreviewItemId, setSelectingPreviewItemId] = useState<string | null>(null)
  const [itemError, setItemError] = useState<string | null>(null)
  type BlockTag = { tag_id: string; code: string; label: string; category: string; color: string | null; scope: string }
  const [loadedItemTags, setItemTags] = useState<Record<string, BlockTag[]> | null>(null)
  const [taggingItemId, setTaggingItemId] = useState<string | null>(null)

  const itemIdsKey = items.map(i => i.id).filter(id => !id.startsWith('temp-')).join(',')
  const itemTags: Record<string, BlockTag[]> | null = itemIdsKey ? loadedItemTags : {}
  useEffect(() => {
    const ids = itemIdsKey ? itemIdsKey.split(',') : []
    if (!ids.length) return
    createClient()
      .from('entity_tags')
      .select('entity_id, tags ( id, code, label, category, color, scope, is_active )')
      .in('entity_id', ids)
      .then(({ data }) => {
        const map: Record<string, BlockTag[]> = {}
        for (const row of data ?? []) {
          const t = (Array.isArray(row.tags) ? row.tags[0] : row.tags) as
            (Omit<BlockTag, 'tag_id'> & { id: string; is_active: boolean }) | null
          if (!t?.is_active) continue
          ;(map[row.entity_id] ??= []).push({
            tag_id: t.id, code: t.code, label: t.label,
            category: t.category, color: t.color, scope: t.scope,
          })
        }
        setItemTags(map)
      })
  }, [itemIdsKey])
  const router = useRouter()

  function nextOrderKey(index: number) {
    return String(index + 1).padStart(6, '0')
  }

  function canSaveDocument() {
    return documentTitle.trim().length > 0
  }

  async function saveDocumentDetails() {
    if (!canSaveDocument()) return

    setSavingDocument(true)
    setDocumentError(null)

    const res = await fetch(`/api/documents/${document.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: documentTitle.trim(),
        description: documentDescription.trim() || null,
      }),
    })

    const data = await res.json()
    if (!res.ok) {
      setDocumentError(data.error || 'Failed to update document')
      setSavingDocument(false)
      return
    }

    setIsEditingDocumentDetails(false)
    router.refresh()
    setSavingDocument(false)
  }

  function isFeedPreview(item: DocumentItem) {
    return Boolean(item.content && (item.content.feed_preview as boolean) === true)
  }

  function startEdit(item: DocumentItem) {
    setItemError(null)
    setEditingItemId(item.id)
    setEditingType(item.type)
    setEditingContent(item.content ?? buildDefaultContent(item.type))
  }

  function cancelEdit() {
    setEditingItemId(null)
    setItemError(null)
  }

  async function saveEdit(itemId: string) {
    setSavingItemId(itemId)
    setItemError(null)

    const res = await fetch(`/api/documents/${document.id}/items/${itemId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: editingType, content: editingContent }),
    })

    const data = await res.json()
    if (!res.ok) {
      setItemError(data.error || 'Failed to save item')
      setSavingItemId(null)
      return
    }

    setItems(prev => prev.map(item => (
      item.id === itemId
        ? { ...item, type: editingType, content: editingContent }
        : item
    )))
    setSavingItemId(null)
    setEditingItemId(null)
  }

  async function deleteItem(itemId: string) {
    if (!confirm('Delete this item?')) return

    setDeletingItemId(itemId)
    setItemError(null)

    const res = await fetch(`/api/documents/${document.id}/items/${itemId}`, {
      method: 'DELETE',
    })

    const data = await res.json()
    if (!res.ok) {
      setItemError(data.error || 'Failed to delete item')
      setDeletingItemId(null)
      return
    }

    setItems(prev => prev.filter(item => item.id !== itemId))
    setDeletingItemId(null)
    if (editingItemId === itemId) setEditingItemId(null)
  }

  async function persistOrder(nextItems: DocumentItem[], movingId: string) {
    setMovingItemId(movingId)
    setItemError(null)
    setItems(nextItems)

    try {
      const responses = await Promise.all(
        nextItems
          .filter((item) => item.id && !item.id.startsWith('temp-'))
          .map((item) => fetch(`/api/documents/${document.id}/items/${item.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ order_key: item.order_key }),
          }))
      )

      const failed = responses.find((res) => !res.ok)
      if (failed) {
        let message = 'Failed to persist new item order'
        try {
          const data = await failed.json()
          if (typeof data?.error === 'string') message = data.error
        } catch {}
        setItemError(message)
      }
    } finally {
      setMovingItemId(null)
    }
  }

  async function reorderItems(fromIndex: number, toIndex: number) {
    if (toIndex < 0 || toIndex >= items.length || fromIndex === toIndex) return

    const moving = items[fromIndex]
    if (!moving?.id) return

    const reordered = [...items]
    const [moved] = reordered.splice(fromIndex, 1)
    reordered.splice(toIndex, 0, moved)

    const withOrder = reordered.map((item, index) => ({
      ...item,
      order_key: nextOrderKey(index),
    }))

    await persistOrder(withOrder, moving.id)
  }

  async function moveItem(fromIndex: number, direction: -1 | 1) {
    await reorderItems(fromIndex, fromIndex + direction)
  }

  async function handleDrop(targetIndex: number) {
    if (!draggingItemId) return
    const fromIndex = items.findIndex((item) => item.id === draggingItemId)
    setDraggingItemId(null)
    if (fromIndex < 0) return
    await reorderItems(fromIndex, targetIndex)
  }

  async function setFeedPreview(itemId: string) {
    const target = items.find((item) => item.id === itemId)
    if (!target) return

    setSelectingPreviewItemId(itemId)
    setItemError(null)

    const nextItems = items.map((item) => {
      const baseContent = item.content ?? {}
      if (item.id === itemId) {
        return {
          ...item,
          content: { ...baseContent, feed_preview: true },
        }
      }

      if (baseContent.feed_preview === true) {
        return {
          ...item,
          content: { ...baseContent, feed_preview: false },
        }
      }

      return item
    })

    setItems(nextItems)

    const updates = nextItems
      .filter((item) => item.id && !item.id.startsWith('temp-'))
      .filter((item) => item.id === itemId || (item.content?.feed_preview as boolean | undefined) === false)

    const responses = await Promise.all(
      updates.map((item) => fetch(`/api/documents/${document.id}/items/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: item.content }),
      }))
    )

    const failed = responses.find((res) => !res.ok)
    if (failed) {
      let message = 'Failed to set feed preview item'
      try {
        const data = await failed.json()
        if (typeof data?.error === 'string') message = data.error
      } catch {}
      setItemError(message)
    }

    setSelectingPreviewItemId(null)
  }

  return (
    <div>
      <div className="mb-6">
        {!isEditingDocumentDetails ? (
          <button
            type="button"
            onClick={() => setIsEditingDocumentDetails(true)}
            className="w-full text-left bg-white border rounded-xl p-4 hover:border-blue-300 hover:shadow-sm transition-all"
          >
            <h1 className="text-3xl font-bold text-gray-900 mb-1">
              {documentTitle}
            </h1>
            {documentDescription ? (
              <p className="text-gray-500">{documentDescription}</p>
            ) : (
              <p className="text-sm text-gray-400 italic">
                Click the title to add a description.
              </p>
            )}
          </button>
        ) : (
          <div className="bg-white border rounded-xl p-4 space-y-3">
            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">
                Title
              </label>
              <input
                type="text"
                value={documentTitle}
                onChange={e => setDocumentTitle(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="Document title"
                autoFocus
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">
                Description
              </label>
              <textarea
                value={documentDescription}
                onChange={e => setDocumentDescription(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                rows={3}
                placeholder="Add a short description for this document"
              />
            </div>

            {documentError && (
              <p className="text-sm text-red-600">{documentError}</p>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void saveDocumentDetails()}
                disabled={savingDocument || !canSaveDocument()}
                className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors"
              >
                {savingDocument ? 'Saving...' : 'Save document details'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDocumentTitle(document.title)
                  setDocumentDescription(document.description ?? '')
                  setDocumentError(null)
                  setIsEditingDocumentDetails(false)
                }}
                className="text-sm text-gray-500 hover:text-gray-700 transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="space-y-3 mb-6">
        {itemError && (
          <p className="text-sm text-red-600">{itemError}</p>
        )}
        {items.length === 0 ? (
          <p className="text-gray-400 text-sm italic py-4">
            No content yet. Add a block below.
          </p>
        ) : (
          items.map((item, index) => {
            const itemType = typeof item?.type === 'string' ? item.type : 'text'
            const itemId = typeof item?.id === 'string' ? item.id : `temp-${index}`

            return (
            <div
                 key={itemId}
                 draggable={editingItemId !== itemId}
                 onDragStart={() => setDraggingItemId(itemId)}
                 onDragEnd={() => setDraggingItemId(null)}
                 onDragOver={(e) => e.preventDefault()}
                 onDrop={() => { void handleDrop(index) }}
                 className={itemType === 'divider'
                   ? ''
                   : `bg-white border rounded-xl p-4 ${draggingItemId === itemId ? 'opacity-60' : ''}`}
            >
              {itemType !== 'divider' && itemType !== 'heading' && (
                <p className="text-xs text-gray-400 uppercase tracking-wide
                              mb-2 font-medium">
                  {itemType.replace(/_/g, ' ')}
                </p>
              )}
              {editingItemId === itemId ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {ITEM_CATEGORIES.flatMap((cat) => cat.items).map((choice) => (
                      <button
                        key={`edit-${itemId}-${choice.type}`}
                        type="button"
                        onClick={() => {
                          setEditingType(choice.type)
                          setEditingContent(buildDefaultContent(choice.type))
                        }}
                        className={editingType === choice.type
                          ? 'px-2.5 py-1 rounded text-xs bg-blue-600 text-white'
                          : 'px-2.5 py-1 rounded text-xs bg-gray-100 text-gray-600 hover:bg-gray-200'}
                      >
                        {choice.label}
                      </button>
                    ))}
                  </div>

                  <ItemForm
                    type={editingType}
                    content={editingContent}
                    onChange={setEditingContent}
                  />

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => saveEdit(itemId)}
                      disabled={savingItemId === itemId}
                      className="bg-blue-600 text-white px-3 py-1.5 rounded text-xs font-medium
                                 hover:bg-blue-700 disabled:opacity-50"
                    >
                      {savingItemId === itemId ? 'Saving...' : 'Save'}
                    </button>
                    <button
                      type="button"
                      onClick={cancelEdit}
                      className="px-3 py-1.5 rounded text-xs text-gray-600 hover:text-gray-800"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {renderItem({ ...item, type: itemType })}
                  {itemTags && !itemId.startsWith('temp-')
                    && (taggingItemId === itemId || (itemTags[itemId]?.length ?? 0) > 0) && (
                    <div className="mt-3">
                      <TagPicker
                        entityId={itemId}
                        entityKind="document_item"
                        initialTags={itemTags[itemId] ?? []}
                        localContexts={[{ id: document.id, kind: 'document', label: '📄 This document' }]}
                        onChange={tags => setItemTags(prev => ({ ...prev, [itemId]: tags as BlockTag[] }))}
                        compact
                      />
                    </div>
                  )}
                  <div className="mt-3 pt-3 border-t border-gray-100 flex gap-3">
                    <span className="text-xs text-gray-400 select-none" title="Drag to reorder">
                      ⋮⋮
                    </span>
                    <button
                      type="button"
                      onClick={() => setTaggingItemId(taggingItemId === itemId ? null : itemId)}
                      disabled={!itemTags || itemId.startsWith('temp-')}
                      className="text-xs text-gray-600 hover:text-gray-800 disabled:opacity-40"
                    >
                      🏷 Tag
                    </button>
                    <button
                      type="button"
                      onClick={() => setFeedPreview(itemId)}
                      disabled={selectingPreviewItemId !== null || isFeedPreview(item)}
                      className="text-xs text-indigo-600 hover:text-indigo-700 disabled:opacity-40"
                    >
                      {isFeedPreview(item)
                        ? 'Feed preview ✓'
                        : selectingPreviewItemId === itemId
                          ? 'Setting...'
                          : 'Set as feed preview'}
                    </button>
                    <button
                      type="button"
                      onClick={() => moveItem(index, -1)}
                      disabled={index === 0 || movingItemId !== null}
                      className="text-xs text-gray-600 hover:text-gray-800 disabled:opacity-40"
                    >
                      ↑ Up
                    </button>
                    <button
                      type="button"
                      onClick={() => moveItem(index, 1)}
                      disabled={index === items.length - 1 || movingItemId !== null}
                      className="text-xs text-gray-600 hover:text-gray-800 disabled:opacity-40"
                    >
                      ↓ Down
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit({ ...item, type: itemType })}
                      className="text-xs text-blue-600 hover:text-blue-700"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteItem(itemId)}
                      disabled={deletingItemId === itemId}
                      className="text-xs text-red-600 hover:text-red-700 disabled:opacity-50"
                    >
                      {deletingItemId === itemId ? 'Deleting...' : 'Delete'}
                    </button>
                  </div>
                </>
              )}
            </div>
          )})
        )}
      </div>

      <AddItemForm
        documentId={document.id}
        onAdd={item => setItems(prev => [...prev, item])}
      />
    </div>
  )
}