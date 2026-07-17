import { createClient } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import MonthView from '@/components/calendar/MonthView'

export default async function CalendarPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  const { data: calendar } = await supabase
    .from('calendars')
    .select('*')
    .eq('id', id)
    .is('deleted_at', null)
    .single()

  if (!calendar) notFound()

  // load current month events
  const now   = new Date()
  const from  = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()
  const to    = new Date(now.getFullYear(), now.getMonth() + 2, 0).toISOString()

  const { data: events } = await supabase
    .from('calendar_events')
    .select('*')
    .eq('calendar_id', id)
    .is('deleted_at', null)
    .gte('starts_at', from)
    .lte('starts_at', to)
    .order('starts_at', { ascending: true })

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white border-b px-6 py-4
                      flex items-center gap-4">
        <Link
          href="/calendar"
          className="text-gray-400 hover:text-gray-600
                     text-sm transition-colors"
        >
          ← Calendars
        </Link>
        <div
          className="w-3 h-3 rounded-full shrink-0"
          style={{ backgroundColor: calendar.color ?? '#3b82f6' }}
        />
        <h1 className="text-sm font-medium text-gray-900">
          {calendar.name}
        </h1>
        <span className="text-xs text-gray-400 border border-gray-200
                         rounded px-2 py-1 ml-auto">
          {calendar.visibility}
        </span>
      </nav>

      <main className="max-w-5xl mx-auto p-6">
        <MonthView
          calendarId={calendar.id}
          calendarColor={calendar.color ?? '#3b82f6'}
          initialEvents={events ?? []}
        />
      </main>
    </div>
  )
}