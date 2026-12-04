'use client'

import { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { z } from 'zod'

const NotificationSchema = z.object({
  id: z.string(), kind: z.string(), title: z.string(), body: z.string().nullable(),
  link_url: z.string().nullable(), is_read: z.boolean(), created_at: z.string(),
})
type Notification = z.infer<typeof NotificationSchema>

async function fetchNotificationList(signal?: AbortSignal) {
  const res = await fetch('/api/notifications', { signal })
  if (!res.ok) throw new Error('Unable to load notifications')
  const notifications = z.array(NotificationSchema).parse(await res.json())
  const unreadCount = z.coerce.number().int().min(0).parse(res.headers.get('X-Unread-Count'))
  return { notifications, unreadCount }
}

export default function NotificationBell() {
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [unreadCount,   setUnreadCount]   = useState(0)
  const [open,          setOpen]          = useState(false)
  const [loading,       setLoading]       = useState(false)
  const [error, setError] = useState<string | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  async function loadNotifications() {
    setLoading(true)
    setError(null)
    try {
      const data = await fetchNotificationList()
      setNotifications(data.notifications)
      setUnreadCount(data.unreadCount)
    } catch (error) { setError(error instanceof Error ? error.message : 'Unable to load notifications') }
    finally { setLoading(false) }
  }

  async function markAllRead() {
    setError(null)
    try {
      const res = await fetch('/api/notifications', { method: 'PATCH' })
      if (!res.ok) throw new Error('Unable to mark notifications read')
      setNotifications(prev => prev.map(n => ({ ...n, is_read: true })))
      setUnreadCount(0)
    } catch (error) { setError(error instanceof Error ? error.message : 'Unable to mark read') }
  }

  useEffect(() => {
    const controller = new AbortController()
    const supabase = createClient()
    let channel: ReturnType<typeof supabase.channel> | undefined
    let latestRequest = 0

    async function fetchNotifications() {
      const request = ++latestRequest
      try {
        setLoading(true)
        const data = await fetchNotificationList(controller.signal)
        if (controller.signal.aborted || request !== latestRequest) return
        setNotifications(data.notifications)
        setUnreadCount(data.unreadCount)
        setError(null)
      } catch (error) {
        if (controller.signal.aborted || request !== latestRequest) return
        console.error('Failed to load notifications:', error)
        setError(error instanceof Error ? error.message : 'Unable to load notifications')
      } finally {
        if (!controller.signal.aborted && request === latestRequest) {
          setLoading(false)
        }
      }
    }

    async function subscribe() {
      const { data: { user }, error } = await supabase.auth.getUser()
      if (controller.signal.aborted) return
      if (error || !user) { setError(error?.message ?? 'Sign in to view notifications'); return }
      channel = supabase.channel(`notifications:${user.id}`)
        .on('postgres_changes', {
          event: '*', schema: 'public', table: 'notifications', filter: `profile_id=eq.${user.id}`,
        }, () => { void fetchNotifications() })
        .subscribe()
      await fetchNotifications()
    }
    void subscribe()

    return () => {
      controller.abort('notification-bell-unmounted')
      if (channel) void supabase.removeChannel(channel)
    }
  }, [])

  // close on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (panelRef.current &&
          !panelRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  return (
    <div className="relative" ref={panelRef}>
      <button
        onClick={() => {
          setOpen(!open)
          if (!open) loadNotifications()
        }}
        className="relative p-2 text-gray-500 hover:text-gray-900
                   transition-colors"
        aria-label="Notifications"
      >
        <svg className="w-5 h-5" fill="none" stroke="currentColor"
             viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round"
                strokeWidth={2}
                d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118
                   14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0
                   10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0
                   .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3
                   0 11-6 0v-1m6 0H9" />
        </svg>
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 w-4 h-4
                           bg-red-500 text-white text-xs rounded-full
                           flex items-center justify-center font-medium">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-80
                        bg-white border border-gray-200 rounded-xl
                        shadow-lg z-50 overflow-hidden">
          <div className="flex items-center justify-between
                          px-4 py-3 border-b">
            <h3 className="text-sm font-semibold text-gray-900">
              Notifications
            </h3>
            <div className="flex items-center gap-3">
              <Link
                href="/notifications"
                onClick={() => setOpen(false)}
                className="text-xs text-blue-600 hover:text-blue-800"
              >
                Dashboard
              </Link>
              <Link
                href="/messages"
                onClick={() => setOpen(false)}
                className="text-xs text-gray-600 hover:text-gray-900 transition-colors"
              >
                Messages
              </Link>
              {unreadCount > 0 && (
                <button
                  onClick={markAllRead}
                  className="text-xs text-blue-600 hover:text-blue-800
                           transition-colors"
                >
                  Mark all read
                </button>
              )}
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto">
            {error && <p role="alert" className="text-red-600 text-xs px-4 py-2">{error}</p>}
            {loading ? (
              <div className="px-4 py-8 text-center">
                <div className="w-5 h-5 border-2 border-blue-500
                                border-t-transparent rounded-full
                                animate-spin mx-auto" />
              </div>
            ) : notifications.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="text-sm text-gray-400">
                  No notifications yet
                </p>
              </div>
            ) : (
              notifications.map(n => (
                <div
                  key={n.id}
                  className={`
                    px-4 py-3 border-b last:border-0
                    ${n.is_read ? 'bg-white' : 'bg-blue-50'}
                  `}
                >
                  <p className={`
                    text-sm font-medium
                    ${n.is_read ? 'text-gray-700' : 'text-gray-900'}
                  `}>
                    {n.title}
                  </p>
                  {n.body && (
                    <p className="text-xs text-gray-500 mt-0.5 truncate">
                      {n.body}
                    </p>
                  )}
                  <p className="text-xs text-gray-400 mt-1">
                    {new Date(n.created_at).toLocaleTimeString([], {
                      hour: '2-digit', minute: '2-digit'
                    })}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}