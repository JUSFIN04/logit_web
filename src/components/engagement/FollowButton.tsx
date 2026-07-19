'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'

export default function FollowButton({
  entityId,
  entityKind,
  initialFollowing,
  initialCount,
}: {
  entityId:        string
  entityKind:      string
  initialFollowing: boolean
  initialCount:    number
}) {
  const [following, setFollowing] = useState(initialFollowing)
  const [count,     setCount]     = useState(initialCount)
  const [loading,   setLoading]   = useState(false)
  const supabase = createClient()

  async function toggle() {
    setLoading(true)

    if (following) {
      const { error } = await supabase
        .from('follows')
        .delete()
        .eq('entity_id', entityId)

      if (!error) {
        setFollowing(false)
        setCount(c => c - 1)
      }
    } else {
      const { error } = await supabase
        .from('follows')
        .insert({
          entity_id:          entityId,
          entity_kind:        entityKind,
          notification_level: 'major',
        })

      if (!error) {
        setFollowing(true)
        setCount(c => c + 1)
      }
    }

    setLoading(false)
  }

  return (
    <button
      onClick={toggle}
      disabled={loading}
      className={`
        flex items-center gap-1.5 px-3 py-1.5 rounded-lg
        text-sm font-medium border transition-colors
        ${following
          ? 'bg-gray-900 border-gray-900 text-white hover:bg-gray-700'
          : 'bg-white border-gray-200 text-gray-600 hover:border-gray-400'}
        disabled:opacity-50
      `}
    >
      {following ? '✓ Following' : '+ Follow'}
      {count > 0 && (
        <span className={`
          text-xs px-1.5 py-0.5 rounded-full
          ${following
            ? 'bg-white/20 text-white'
            : 'bg-gray-100 text-gray-500'}
        `}>
          {count}
        </span>
      )}
    </button>
  )
}