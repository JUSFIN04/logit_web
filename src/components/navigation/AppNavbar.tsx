import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import SearchBar from '@/components/search/SearchBar'
import NotificationBell from '@/components/notifications/NotificationBell'

type NavKey = 'feed' | 'dashboard' | 'calendar' | 'messages'

function linkClass(active: boolean) {
  return active
    ? 'text-sm font-medium text-blue-600'
    : 'text-sm text-gray-500 hover:text-gray-900 transition-colors'
}

export default async function AppNavbar({
  active,
}: {
  active?: NavKey
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  let username = 'profile'
  if (user) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('username')
      .eq('id', user.id)
      .single()
    username = profile?.username ?? 'profile'
  }

  return (
    <nav className="bg-white border-b px-6 py-4 flex items-center gap-4">
      <Link href="/dashboard" className="text-xl font-bold text-gray-900">
        Logit
      </Link>

      <div className="hidden md:flex items-center gap-4 shrink-0">
        <Link href="/feed" className={linkClass(active === 'feed')}>
          Feed
        </Link>
        <Link href="/dashboard" className={linkClass(active === 'dashboard')}>
          Dashboard
        </Link>
        <Link href="/calendar" className={linkClass(active === 'calendar')}>
          Calendar
        </Link>
        <Link href="/messages" className={linkClass(active === 'messages')}>
          Messages
        </Link>
      </div>

      <div className="flex-1 min-w-0 max-w-xl">
        <SearchBar />
      </div>

      <div className="ml-auto flex items-center gap-3 shrink-0">
        <NotificationBell />
        <Link
          href="/profile"
          className="text-sm text-gray-500 hover:text-gray-900 transition-colors"
        >
          @{username}
        </Link>
      </div>
    </nav>
  )
}