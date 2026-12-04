import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import CalendarList from '@/components/calendar/CalendarList'
import CalendarOverview from '@/components/calendar/CalendarOverview'
import AppNavbar from '@/components/navigation/AppNavbar'

export default async function CalendarsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  const { data: calendars } = await supabase
    .from('calendars')
    .select('*')
    .is('deleted_at', null)
    .order('created_at', { ascending: false })

  const { data: shareableCalendarIds, error: shareableCalendarsError } =
    await supabase.rpc('get_manageable_entity_ids', { p_table: 'calendars' })
  if (shareableCalendarsError) console.error('Unable to load shareable calendars:', shareableCalendarsError)

  const now = new Date()
  const from = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()
  const to = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString()

  const calendarIds = (calendars ?? []).map(calendar => calendar.id)
  const { data: events } = calendarIds.length
    ? await supabase
        .from('calendar_events')
        .select('id, calendar_id, title, starts_at, ends_at, is_all_day, status, description, location')
        .in('calendar_id', calendarIds)
        .is('deleted_at', null)
        .gte('starts_at', from)
        .lte('starts_at', to)
        .order('starts_at', { ascending: true })
    : { data: [] }

  return (
    <div className="min-h-screen bg-gray-50">
      <AppNavbar active="calendar" />

      <main className="max-w-3xl mx-auto p-6">
        <div className="mb-6">
          <CalendarOverview
            calendars={calendars ?? []}
            events={events ?? []}
          />
        </div>

        <h1 className="text-lg font-semibold text-gray-900 mb-4">Calendars</h1>
        <CalendarList
          initialCalendars={calendars ?? []}
          shareableCalendarIds={shareableCalendarIds ?? []}
        />
      </main>
    </div>
  )
}