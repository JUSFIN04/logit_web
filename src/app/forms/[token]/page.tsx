import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { createClient } from '@/lib/supabase/server'
import { BearerToken, GuestFormView } from '@/lib/discussions'
import { hashBearerToken } from '@/lib/bearer-tokens'
import GuestForm from '@/components/forms/GuestForm'

export const metadata: Metadata = { title: 'Guest form', robots: { index: false, follow: false }, referrer: 'no-referrer' }

export default async function GuestFormPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!BearerToken.safeParse(token).success) notFound()
  const db = await createClient()
  const { data, error } = await db.rpc('resolve_guest_form', { p_token_hash: hashBearerToken(token) })
  if (error) throw new Error(`Unable to load guest form: ${error.message}`)
  if (!data) notFound()
  const form = GuestFormView.parse(data)
  return (
    <main className="max-w-2xl mx-auto my-8 bg-white border rounded-xl p-6 space-y-4">
      <h1 className="text-2xl font-semibold">{form.title}</h1>
      <p className="text-gray-600 whitespace-pre-wrap">{form.description}</p>
      {form.is_open ? <GuestForm token={token} fields={form.fields} /> : <p>This form is closed.</p>}
    </main>
  )
}
