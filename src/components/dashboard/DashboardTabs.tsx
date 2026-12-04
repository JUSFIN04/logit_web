'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import CalendarOverview from '@/components/calendar/CalendarOverview'
import type { DocumentItem } from '@/components/documents/DocumentEditor'
import DashboardPostsBrowser from '@/components/dashboard/DashboardPostsBrowser'
import DashboardGroupBrowser from '@/components/dashboard/DashboardGroupBrowser'

type Folder = {
  id: string
  name: string
  owner_id: string
  parent_id: string | null
  visibility: string
  created_at: string
}

type Document = {
  id: string
  title: string
  visibility: string
  description: string | null
  folder_id: string | null
  created_at: string
}

type Group = {
  id: string
  name: string
  slug: string
  description: string | null
  visibility: string
  join_policy: string
  created_at: string
}

type GroupEvent = {
  id: string
  event_kind: string
  entity_kind: string
  entity_id: string
  actor_id: string
  created_at: string
  payload: Record<string, unknown>
  profiles: {
    id: string
    username: string
    display_name: string | null
    avatar_url: string | null
  } | null
}

type Calendar = {
  id: string
  name: string
  color: string | null
  visibility: string
}

type CalendarEvent = {
  id: string
  calendar_id: string
  title: string
  starts_at: string
  ends_at: string | null
  is_all_day: boolean
  status: string
  description: string | null
  location: string | null
}

type Profile = {
  id: string
  username: string | null
  display_name: string | null
  bio: string | null
  trust_level: string | null
  reputation_tier: string | null
  avatar_url: string | null
}

export type TabKey = 'calendar' | 'posts' | 'groups' | 'tags' | 'shared' | 'notifications' | 'forms'

function getInitials(profile: Profile | null) {
  const fallback = profile?.username ?? 'U'
  const source = profile?.display_name?.trim() || fallback
  return source.slice(0, 2).toUpperCase()
}

export default function DashboardTabs({
  profile,
  calendars,
  calendarEvents,
  folders,
  documents,
  documentItems,
  groups,
  groupEvents,
  selectedFolderId,
  shareableFolderIds,
  activeTab,
  panel,
  documentPanel,
}: {
  profile: Profile | null
  calendars: Calendar[]
  calendarEvents: CalendarEvent[]
  folders: Folder[]
  documents: Document[]
  documentItems: DocumentItem[]
  groups: Group[]
  groupEvents: GroupEvent[]
  selectedFolderId?: string
  shareableFolderIds: string[]
  activeTab: TabKey
  panel: ReactNode
  documentPanel?: ReactNode
}) {
  const tabs: { key: TabKey; label: string }[] = [
    { key: 'calendar', label: 'Calendar' },
    { key: 'posts', label: 'Posts' },
    { key: 'groups', label: 'Groups' },
    { key: 'tags', label: 'Tags' },
    { key: 'shared', label: 'Shared' },
    { key: 'notifications', label: 'Notifications' },
    { key: 'forms', label: 'Forms' },
  ]

  return (
    <div className="space-y-6">
      <div className="bg-white border rounded-2xl p-5">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-lg font-bold shrink-0">
            {getInitials(profile)}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold text-gray-900 truncate">
              {profile?.display_name || profile?.username || 'Your profile'}
            </h2>
            <p className="text-sm text-gray-500 truncate">
              @{profile?.username || 'profile'}
            </p>
            {profile?.bio && (
              <p className="text-sm text-gray-600 mt-1 line-clamp-2">
                {profile.bio}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2 justify-end">
            {profile?.trust_level && (
              <span className="text-xs bg-gray-100 text-gray-600 px-2 py-1 rounded-full">
                {profile.trust_level}
              </span>
            )}
            {profile?.reputation_tier && (
              <span className="text-xs bg-blue-50 text-blue-700 px-2 py-1 rounded-full">
                {profile.reputation_tier} reputation
              </span>
            )}
          </div>
        </div>
      </div>

      <nav aria-label="Dashboard sections" className="bg-white border rounded-2xl p-2 flex flex-wrap gap-2">
        {tabs.map(tab => (
          <Link
            key={tab.key}
            href={`/dashboard?${new URLSearchParams({
              tab: tab.key,
              ...(tab.key === 'posts' && selectedFolderId ? { folder: selectedFolderId } : {}),
            })}`}
            aria-current={activeTab === tab.key ? 'page' : undefined}
            className={
              `px-4 py-2 rounded-full text-sm font-medium transition-colors ` +
              (activeTab === tab.key
                ? 'bg-gray-900 text-white shadow-sm'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200')
            }
          >
            {tab.label}
          </Link>
        ))}
      </nav>

      {activeTab === 'calendar' && (
        <div className="space-y-4">
          <CalendarOverview calendars={calendars} events={calendarEvents} />
          <div className="bg-white border rounded-xl p-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-gray-900">Calendar</p>
              <p className="text-xs text-gray-500">Manage events and reminders.</p>
            </div>
            <Link
              href="/calendar"
              className="text-sm text-blue-600 hover:text-blue-700 font-medium transition-colors"
            >
              Open calendar
            </Link>
          </div>
        </div>
      )}

      {activeTab === 'posts' && (
        documentPanel ?? <DashboardPostsBrowser
          key={selectedFolderId ?? 'all-posts'}
          documents={documents}
          documentItems={documentItems}
          folders={folders}
          folderId={selectedFolderId}
          shareableFolderIds={shareableFolderIds}
        />
      )}

      {activeTab === 'groups' && (
        <DashboardGroupBrowser initialGroups={groups} initialEvents={groupEvents} />
      )}
      {panel}
    </div>
  )
}