import { redirect } from 'next/navigation'

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ filter?: string; page?: string }> }) {
  const { filter, page } = await searchParams
  const query = new URLSearchParams({ tab: 'notifications' })
  if (filter) query.set('filter', filter)
  if (page) query.set('page', page)
  redirect(`/dashboard?${query}`)
}
