import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import NotificationActions from '@/components/notifications/NotificationActions'
import RefreshDashboard from '@/components/notifications/RefreshDashboard'

const Filter = z.enum(['all', 'unread', 'discussion_reply', 'guest_submission'])

export default async function NotificationsPanel({ query }: { query: { filter?: string; page?: string } }) {
  const parsed = z.object({ filter: Filter.default('all'), page: z.coerce.number().int().min(0).max(1000).default(0) }).safeParse(query)
  if (!parsed.success) notFound()
  const { filter, page } = parsed.data
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) redirect('/sign-in?next=/notifications')
  let notificationsQuery = db.from('notifications').select('id, title, body, kind, link_url, is_read, created_at')
    .eq('profile_id', user.id).order('created_at', { ascending: false }).order('id')
  if (filter === 'unread') notificationsQuery = notificationsQuery.eq('is_read', false)
  else if (filter !== 'all') notificationsQuery = notificationsQuery.eq('kind', filter)
  const { data, error } = await notificationsQuery.range(page * 30, page * 30 + 30)
  if (error) throw new Error(`Unable to load notifications: ${error.message}`)
  const rows = data ?? []
  return (
    <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-semibold">Notification dashboard</h1><RefreshDashboard /><NotificationActions /></div>
        <nav aria-label="Notification filters" className="flex flex-wrap gap-3">
          {Filter.options.map(value => <Link key={value} href={`/dashboard?tab=notifications&filter=${value}`} aria-current={filter === value ? 'page' : undefined} className={`border rounded px-3 py-2 text-sm ${filter === value ? 'bg-blue-600 text-white' : 'bg-white'}`}>
            {{ all: 'All', unread: 'Unread', discussion_reply: 'Discussions', guest_submission: 'Guest forms' }[value]}
          </Link>)}
        </nav>
        <p className="text-sm text-gray-500">Private messages remain in <Link href="/messages" className="text-blue-700">their own inbox</Link>. Guest participants use private receipt links. Email/SMS delivery is not enabled yet.</p>
        {rows.length === 0 && <p className="bg-white border rounded-xl p-8 text-gray-500">No notifications in this view.</p>}
        {rows.slice(0, 30).map(notification => {
          const href = typeof notification.link_url === 'string' && notification.link_url.startsWith('/') && !notification.link_url.startsWith('//') && !notification.link_url.includes('\\')
            ? notification.link_url : null
          return <article key={notification.id} className={`bg-white border rounded-xl p-4 space-y-2 ${notification.is_read ? '' : 'border-blue-300'}`}>
            <h2 className="font-semibold">{href ? <Link href={href} className="text-blue-700">{notification.title}</Link> : notification.title}</h2>
            {notification.body && <p className="text-sm whitespace-pre-wrap">{notification.body}</p>}
            <p className="text-xs text-gray-500">{new Date(notification.created_at).toLocaleString()} · {notification.is_read ? 'Read' : 'Unread'}</p>
            {!notification.is_read && <NotificationActions id={notification.id} />}
          </article>
        })}
        <nav aria-label="Notification pagination" className="flex gap-4 text-blue-700">
          {page > 0 && <Link href={`/dashboard?tab=notifications&filter=${filter}&page=${page - 1}`}>Newer</Link>}
          {rows.length > 30 && page < 1000 && <Link href={`/dashboard?tab=notifications&filter=${filter}&page=${page + 1}`}>Older</Link>}
        </nav>
    </section>
  )
}
