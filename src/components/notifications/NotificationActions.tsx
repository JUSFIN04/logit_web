'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { sendJson } from '@/lib/client-json'

export default function NotificationActions({ id }: { id?: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function markRead() {
    setBusy(true)
    setError(null)
    try {
      await sendJson('/api/notifications', 'PATCH', id ? { id } : {})
      router.refresh()
    } catch (error) { setError(error instanceof Error ? error.message : 'Unable to mark read') }
    finally { setBusy(false) }
  }
  return <div><button disabled={busy} onClick={markRead} className="text-blue-700 text-xs">{busy ? 'Saving...' : id ? 'Mark read' : 'Mark all read'}</button>{error && <p role="alert" className="text-red-600 text-xs">{error}</p>}</div>
}
