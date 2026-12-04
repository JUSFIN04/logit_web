'use client'

import { useRouter } from 'next/navigation'
import { useTransition } from 'react'

export default function RefreshDashboard() {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  return <button disabled={pending} onClick={() => startTransition(() => router.refresh())} className="text-blue-700 text-sm">{pending ? 'Refreshing...' : 'Refresh updates'}</button>
}
