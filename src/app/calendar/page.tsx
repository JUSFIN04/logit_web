import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import CalendarList from '@/components/calendar/CalendarList'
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

  return (
    <div className="min-h-screen bg-gray-50">
      <AppNavbar active="calendar" />

      <main className="max-w-3xl mx-auto p-6">
        <h1 className="text-lg font-semibold text-gray-900 mb-4">Calendars</h1>
        <CalendarList initialCalendars={calendars ?? []} />
      </main>
    </div>
  )
}