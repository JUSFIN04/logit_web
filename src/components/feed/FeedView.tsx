'use client'

import { useState } from 'react'
import Link from 'next/link'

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
  visibility:  string
  created_at:  string
  updated_at:  string
  owner_id:    string
  profiles:    Profile
  folders:     { id: string; name: string } | null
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

  return (
    <Link
      href={`/documents/${doc.id}`}
      className="block bg-white border rounded-xl p-5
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
              <span className="text-xs bg-gray-100 text-gray-500
                               px-1.5 py-0.5 rounded">
                you
              </span>
            )}
            <span className="text-xs text-gray-400 ml-auto shrink-0">
              {timeAgo(doc.updated_at)}
            </span>
          </div>

          <h3 className="text-base font-semibold text-gray-900
                         group-hover:text-blue-700 transition-colors
                         truncate mb-1">
            {doc.title}
          </h3>

          {doc.description && (
            <p className="text-sm text-gray-500 line-clamp-2 mb-2">
              {doc.description}
            </p>
          )}

          <div className="flex items-center gap-2 flex-wrap">
            {doc.folders && (
              <span className="text-xs text-gray-400 flex items-center gap-1">
                📁 {doc.folders.name}
              </span>
            )}
            <span className={`
              text-xs px-2 py-0.5 rounded-full border
              ${doc.visibility === 'public'
                ? 'bg-green-50 text-green-700 border-green-200'
                : doc.visibility === 'unlisted'
                  ? 'bg-yellow-50 text-yellow-700 border-yellow-200'
                  : 'bg-gray-50 text-gray-500 border-gray-200'}
            `}>
              {doc.visibility}
            </span>
          </div>
        </div>
      </div>
    </Link>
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
          <p className="text-xs text-gray-400 truncate mt-0.5">
            {event.payload.preview}
          </p>
        )}
      </div>
      <span className="text-xs text-gray-400 shrink-0">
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

  return (
    <div className="flex gap-6">

      {/* main feed */}
      <div className="flex-1 min-w-0">

        {/* tabs */}
        <div className="flex gap-1 mb-6 bg-gray-100 p-1
                        rounded-lg w-fit">
          {(['documents','activity'] as Tab[]).map(t => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`
                px-4 py-1.5 rounded-md text-sm font-medium
                transition-colors capitalize
                ${tab === t
                  ? 'bg-white text-gray-900 shadow-sm'
                  : 'text-gray-500 hover:text-gray-900'}
              `}
            >
              {t === 'documents' ? '📄 Documents' : '⚡ Activity'}
            </button>
          ))}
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
              <p className="text-sm text-gray-400 text-center py-8">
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
              { href: '/dashboard', label: '🗂 My Documents' },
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
  )
}