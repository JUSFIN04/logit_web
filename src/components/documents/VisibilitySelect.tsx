'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

type Visibility = 'private' | 'restricted' | 'unlisted' | 'public'

export default function VisibilitySelect({
  documentId,
  initialVisibility,
}: {
  documentId: string
  initialVisibility: Visibility
}) {
  const [visibility, setVisibility] = useState<Visibility>(initialVisibility)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  async function onChange(nextVisibility: Visibility) {
    if (nextVisibility === visibility) return

    const previousVisibility = visibility
    setVisibility(nextVisibility)
    setSaving(true)
    setError(null)

    const res = await fetch(`/api/documents/${documentId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility: nextVisibility }),
    })

    if (!res.ok) {
      let message = 'Failed to update visibility'
      try {
        const data = await res.json()
        if (typeof data?.error === 'string') message = data.error
      } catch {}

      setVisibility(previousVisibility)
      setError(message)
      setSaving(false)
      return
    }

    setSaving(false)
    router.refresh()
  }

  return (
    <div className="flex items-center gap-2">
      <select
        value={visibility}
        onChange={(e) => onChange(e.target.value as Visibility)}
        disabled={saving}
        className="text-xs text-gray-700 border border-gray-200 rounded px-2 py-1 bg-white"
        aria-label="Document visibility"
      >
        <option value="private">private</option>
        <option value="restricted">restricted</option>
        <option value="unlisted">unlisted</option>
        <option value="public">public</option>
      </select>
      {saving && <span className="text-xs text-gray-400">Saving...</span>}
      {error && <span className="text-xs text-red-600">{error}</span>}
    </div>
  )
}
