import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import CalendarList from '@/components/calendar/CalendarList'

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
      <nav className="bg-white border-b px-6 py-4
                      flex items-center gap-4">
        <Link
          href="/dashboard"
          className="text-gray-400 hover:text-gray-600
                     text-sm transition-colors"
        >
          ← Dashboard
        </Link>
        <h1 className="text-lg font-semibold text-gray-900">
          Calendars
        </h1>
      </nav>

      <main className="max-w-3xl mx-auto p-6">
        <CalendarList initialCalendars={calendars ?? []} />
      </main>
    </div>
  )
}