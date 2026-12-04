import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { createClient } from '@/lib/supabase/server'
import { BearerToken, GuestReceipt, verificationLabel } from '@/lib/discussions'
import { hashBearerToken } from '@/lib/bearer-tokens'
import RefreshDashboard from '@/components/notifications/RefreshDashboard'

export const metadata: Metadata = { title: 'Private guest updates', robots: { index: false, follow: false }, referrer: 'no-referrer' }

export default async function GuestReceiptPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!BearerToken.safeParse(token).success) notFound()
  const db = await createClient()
  const { data, error } = await db.rpc('get_guest_receipt', { p_receipt_hash: hashBearerToken(token) })
  if (error) throw new Error(`Unable to load receipt: ${error.message}`)
  if (!data) notFound()
  const receipt = GuestReceipt.parse(data)
  return (
    <main className="max-w-2xl mx-auto my-8 bg-white border rounded-xl p-6 space-y-4">
      <h1 className="text-2xl font-semibold">Your guest updates</h1>
      <p className="text-sm text-gray-600">Bookmark this private link. Anyone holding it can see these updates. No account is required. Email/SMS notifications are not enabled yet.</p>
      <h2 className="text-xl font-semibold">{receipt.title}</h2>
      <p>{receipt.display_name} · <span className="capitalize">{receipt.status}</span></p>
      <p className="text-xs text-gray-500">{verificationLabel(receipt.verification_method)}</p>
      <p className="text-xs text-gray-500">Submitted {new Date(receipt.created_at).toLocaleString()} · Updated {new Date(receipt.updated_at).toLocaleString()}</p>
      <section className="border rounded-lg p-4"><h3 className="font-medium mb-2">Host response</h3><p className="whitespace-pre-wrap break-words">{receipt.host_response || 'No response yet.'}</p></section>
      <RefreshDashboard />
    </main>
  )
}
