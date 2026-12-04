'use client'

import { useState } from 'react'
import Link from 'next/link'
import PostsSplitView from '@/components/dashboard/PostsSplitView'
import { ContractView, TimelineView } from '@/components/documents/StructuredBlocks'

export type GuestItem = { type: string; content: Record<string, unknown> | null }
export type GuestContent = {
  type: 'document' | 'folder' | 'calendar' | 'tag'
  title: string
  description?: string | null
  items?: GuestItem[]
  folders?: { id: string; name: string; depth?: number; parent_id?: string | null }[]
  documents?: { id?: string; folder_id?: string; title: string; description: string | null; items?: GuestItem[] }[]
  events?: { title: string; description: string | null; location: string | null; starts_at: string; ends_at: string | null; is_all_day: boolean }[]
  category?: string
  color?: string | null
}

type Entry = {
  key: string
  kind: GuestContent['type']
  title: string
  description?: string | null
  items?: GuestItem[]
  href?: string
  depth?: number
  root?: boolean
  id?: string
  parentId?: string | null
}

function itemText(content: Record<string, unknown> | null, shared: boolean) {
  if (!content) return ''
  for (const key of ['text', 'question', 'caption', 'description', 'url']) {
    if (typeof content[key] === 'string') return content[key]
  }
  return shared ? JSON.stringify(content) : 'This content type is not available in the guest view.'
}

export default function GuestPostsView({ content, shared, hierarchyAvailable = true }: {
  content: GuestContent
  shared: boolean
  hierarchyAvailable?: boolean
}) {
  const [selectedKey, setSelectedKey] = useState('root')
  const [fullView, setFullView] = useState(false)
  const rootId = content.folders?.find(folder => folder.depth === 0)?.id
  const entries: Entry[] = [
    { key: 'root', id: rootId, kind: content.type, title: content.title, description: content.description, items: content.items, root: true },
    ...(content.type === 'folder' ? (content.folders ?? [])
      .filter(folder => folder.depth !== 0)
      .map(folder => ({
        key: `folder:${folder.id}`, id: folder.id, parentId: folder.parent_id ?? (shared ? undefined : rootId), kind: 'folder' as const, title: folder.name,
        depth: folder.depth, href: shared ? undefined : `/folders/${folder.id}`,
      })) : []),
    ...(content.type === 'folder' ? (content.documents ?? []).map((document, index) => ({
      key: `document:${document.id ?? index}`, id: document.id, parentId: document.folder_id ?? (shared ? undefined : rootId), kind: 'document' as const, title: document.title,
      description: document.description, items: document.items,
      href: !shared && document.id ? `/documents/${document.id}` : undefined,
    })) : []),
  ]
  const selected = entries.find(entry => entry.key === selectedKey) ?? entries[0]
  const parent = shared && hierarchyAvailable && !selected.root
    ? entries.find(entry => entry.kind === 'folder' && entry.id === selected.parentId)
    : undefined
  const children = selected.kind === 'folder'
    ? entries.slice(1).filter(entry => selected.root && (!shared || !hierarchyAvailable)
      ? true
      : entry.parentId === selected.id)
    : []
  const preview = (
    <article id="guest-post-preview" aria-label="Post preview" className="min-w-0 bg-white border rounded-xl p-5 space-y-4">
      <p className="text-sm font-semibold text-gray-900">{fullView ? 'Full view' : 'Post preview'}</p>
      <header>
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-600">{selected.kind}</p>
        <h2 className="mt-2 text-2xl font-bold text-gray-900 wrap-break-word">{selected.title}</h2>
        {selected.description && <p className="mt-2 text-sm text-gray-700 whitespace-pre-wrap">{selected.description}</p>}
      </header>
      <div className="flex flex-wrap gap-4">
        {parent && (
          <button type="button" onClick={() => setSelectedKey(parent.key)} className="text-sm font-medium text-blue-700 hover:underline">
            Back to {parent.title}
          </button>
        )}
        {fullView ? (
          <button type="button" onClick={() => setFullView(false)} className="text-sm font-medium text-blue-700 hover:underline">Back to feed</button>
        ) : selected.href ? (
          <Link href={selected.href} className="text-sm font-medium text-blue-700 hover:underline">Open full view</Link>
        ) : (
          <button type="button" onClick={() => setFullView(true)} className="text-sm font-medium text-blue-700 hover:underline">Open full view</button>
        )}
      </div>
      {selected.kind === 'document' && (
        <section aria-label="Document content" className="border-t pt-4 space-y-3">
          {selected.items === undefined ? <p className="text-sm text-gray-600">Open the document to view its content.</p> :
            selected.items.length === 0 ? <p className="text-sm text-gray-600">No content yet.</p> :
              selected.items.map((item, index) => (
                <div key={index} className="border-b pb-3 last:border-0">
                  <p className="text-xs uppercase text-gray-600">{item.type}</p>
                  {item.type === 'timeline' ? <TimelineView content={item.content} /> :
                    item.type === 'contract' ? <ContractView content={item.content} /> :
                      <p className="whitespace-pre-wrap break-words text-sm text-gray-900">{itemText(item.content, shared)}</p>}
                </div>
              ))}
        </section>
      )}
      {selected.kind === 'folder' && (
        <section className="border-t pt-4 space-y-2" aria-label="Folder contents">
          <h3 className="text-sm font-semibold text-gray-900">
            {shared && !hierarchyAvailable && selected.root ? 'All shared items' : 'Folder contents'}
          </h3>
          {shared && !hierarchyAvailable && !selected.root ? (
            <p className="text-sm text-gray-600">Nested contents require the shared folder hierarchy database update.</p>
          ) : children.length === 0 ? (
            <p className="text-sm text-gray-600">{selected.href ? 'Open the folder to browse its contents.' : 'No items to show.'}</p>
          ) : children.map(entry => entry.href && fullView ? (
            <Link key={entry.key} href={entry.href} className="block rounded border p-3 text-sm text-blue-700 hover:bg-blue-50">{entry.title}</Link>
          ) : (
            <button key={entry.key} type="button" onClick={() => setSelectedKey(entry.key)} className="block w-full text-left rounded border p-3 text-sm text-blue-700 hover:bg-blue-50">{entry.title}</button>
          ))}
        </section>
      )}
      {selected.root && content.type === 'calendar' && (
        <section aria-label="Calendar events" className="border-t pt-4 space-y-3">
          {!content.events?.length && <p className="text-sm text-gray-600">No events to show.</p>}
          {content.events?.map((event, index) => <div key={index} className="border-b pb-3 last:border-0">
            <h3 className="font-medium text-gray-900">{event.title}</h3>
            <p className="text-sm text-gray-700">{event.is_all_day ? 'All day / ' : ''}{new Date(event.starts_at).toLocaleString()}{event.ends_at ? ` - ${new Date(event.ends_at).toLocaleString()}` : ''}</p>
            {event.location && <p className="text-sm text-gray-700">{event.location}</p>}
            {event.description && <p className="whitespace-pre-wrap text-sm text-gray-700">{event.description}</p>}
          </div>)}
        </section>
      )}
      {selected.root && content.type === 'tag' && <p className="text-sm text-gray-700">Category: {content.category}{content.color ? ` / ${content.color}` : ''}</p>}
    </article>
  )

  return (
    <main className="mx-auto w-full max-w-4xl p-6 space-y-4">
      <header className="rounded-xl border bg-white p-5">
        <p className="text-xs font-medium uppercase tracking-wide text-gray-600">{shared ? 'Shared' : 'Guest view'}</p>
        <h1 className="mt-1 text-xl font-bold text-gray-900">{content.title}</h1>
      </header>
      {shared && content.type === 'folder' && !hierarchyAvailable && (
        <p role="status" className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Nested folder contents are unavailable until the shared folder hierarchy database update is applied.
        </p>
      )}
      {fullView ? preview : (
        <PostsSplitView feedId="guest-post-feed"
          feed={<section id="guest-post-feed" aria-label="Feed list" className="min-w-0 bg-white border rounded-xl p-3 space-y-2 md:sticky md:top-6 md:max-h-[calc(100vh-4rem)] md:overflow-y-auto">
            <h2 className="text-sm font-semibold text-gray-900 px-2 py-1">Feed list</h2>
            {entries.map(entry => <button key={entry.key} type="button" aria-controls="guest-post-preview"
              aria-pressed={selected.key === entry.key} onClick={() => setSelectedKey(entry.key)}
              className={`block w-full text-left border rounded-lg p-3 transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 ${selected.key === entry.key ? 'border-blue-400 bg-blue-50' : 'border-gray-200 hover:border-blue-300'}`}>
              <span className="block text-xs font-semibold uppercase tracking-wide text-gray-600">{entry.kind}</span>
              <span className="block mt-1 text-sm font-medium text-gray-900 wrap-break-word">{entry.depth && entry.depth > 1 ? `${'— '.repeat(Math.min(entry.depth - 1, 15))}` : ''}{entry.title}</span>
              {entry.description && <span className="block mt-2 text-xs text-gray-600 line-clamp-2">{entry.description}</span>}
            </button>)}
          </section>}
          preview={preview}
        />
      )}
      <p className="text-sm text-gray-600">{shared ? 'This is a read-only share.' : 'Viewing as a guest.'}</p>
    </main>
  )
}
