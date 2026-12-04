import { redirect } from 'next/navigation'

export default async function FormsPage({ searchParams }: { searchParams: Promise<{ form?: string; page?: string }> }) {
  const { form, page } = await searchParams
  const query = new URLSearchParams({ tab: 'forms' })
  if (form) query.set('form', form)
  if (page) query.set('page', page)
  redirect(`/dashboard?${query}`)
}
