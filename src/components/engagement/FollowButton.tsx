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
  const [error, setError] = useState<string | null>(null)
  const supabase = createClient()

  async function toggle() {
    setLoading(true)
    setError(null)
    try {
      const { data: { user }, error: authError } = await supabase.auth.getUser()
      if (authError) throw authError
      if (!user) throw new Error('Sign in to follow this resource')
      if (following) {
        const { error } = await supabase
        .from('follows')
        .delete()
        .eq('entity_id', entityId)
        .eq('profile_id', user.id)

        if (error) throw error
        setFollowing(false)
        setCount(c => Math.max(0, c - 1))
      } else {
        const { error } = await supabase
        .from('follows')
        .insert({
          profile_id: user.id,
          entity_id:          entityId,
          entity_kind:        entityKind,
          notification_level: 'major',
        })

        if (error) throw error
        setFollowing(true)
        setCount(c => c + 1)
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to update follow')
    } finally { setLoading(false) }
  }

  return (
    <div>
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
      {error && <p role="alert" className="text-xs text-red-600 mt-1">{error}</p>}
    </div>
  )
}