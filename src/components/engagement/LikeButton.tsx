'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'

type Props = {
  entityId:    string
  entityKind:  string
  initialCount: number
  initialReaction: string | null // null = not yet liked
}

const REACTIONS = [
  { code: 'like',       emoji: '👍', label: 'Like' },
  { code: 'love',       emoji: '❤️', label: 'Love' },
  { code: 'insightful', emoji: '💡', label: 'Insightful' },
  { code: 'curious',    emoji: '🤔', label: 'Curious' },
  { code: 'celebrate',  emoji: '🎉', label: 'Celebrate' },
  { code: 'support',    emoji: '🤝', label: 'Support' },
]

export default function LikeButton({
  entityId,
  entityKind,
  initialCount,
  initialReaction,
}: Props) {
  const [count,     setCount]     = useState(initialCount)
  const [reaction,  setReaction]  = useState<string | null>(initialReaction)
  const [loading,   setLoading]   = useState(false)
  const [showPicker, setShowPicker] = useState(false)
  const supabase = createClient()

  async function handleReact(code: string) {
    setLoading(true)
    setShowPicker(false)

    if (reaction === code) {
      // unlike
      const { error } = await supabase
        .from('likes')
        .delete()
        .eq('entity_id', entityId)

      if (!error) {
        setReaction(null)
        setCount(c => c - 1)
      }
    } else if (reaction) {
      // change reaction
      const { error } = await supabase
        .from('likes')
        .update({ reaction: code })
        .eq('entity_id', entityId)

      if (!error) setReaction(code)
    } else {
      // new like
      const { error } = await supabase
        .from('likes')
        .insert({
          entity_id:   entityId,
          entity_kind: entityKind,
          reaction:    code,
        })

      if (!error) {
        setReaction(code)
        setCount(c => c + 1)
      }
    }

    setLoading(false)
  }

  const activeReaction = REACTIONS.find(r => r.code === reaction)

  return (
    <div className="relative">
      <button
        onClick={() => {
          if (reaction) {
            handleReact(reaction)   // click active = unlike
          } else {
            setShowPicker(!showPicker)
          }
        }}
        onMouseEnter={() => !reaction && setShowPicker(true)}
        onMouseLeave={() => setShowPicker(false)}
        disabled={loading}
        className={`
          flex items-center gap-1.5 px-3 py-1.5 rounded-lg
          text-sm font-medium border transition-colors
          ${reaction
            ? 'bg-blue-50 border-blue-200 text-blue-700'
            : 'bg-white border-gray-200 text-gray-600 hover:border-blue-200'}
          disabled:opacity-50
        `}
      >
        <span>{activeReaction?.emoji ?? '👍'}</span>
        <span>{activeReaction?.label ?? 'Like'}</span>
        {count > 0 && (
          <span className={`
            text-xs px-1.5 py-0.5 rounded-full
            ${reaction
              ? 'bg-blue-100 text-blue-700'
              : 'bg-gray-100 text-gray-500'}
          `}>
            {count}
          </span>
        )}
      </button>

      {/* reaction picker */}
      {showPicker && (
        <div
          className="absolute bottom-full left-0 mb-2 bg-white
                     border border-gray-200 rounded-xl shadow-lg
                     p-2 flex gap-1 z-10"
          onMouseEnter={() => setShowPicker(true)}
          onMouseLeave={() => setShowPicker(false)}
        >
          {REACTIONS.map(r => (
            <button
              key={r.code}
              onClick={() => handleReact(r.code)}
              title={r.label}
              className={`
                w-9 h-9 flex items-center justify-center
                rounded-lg text-lg hover:bg-gray-100
                transition-all hover:scale-125
                ${reaction === r.code ? 'bg-blue-50 ring-1 ring-blue-300' : ''}
              `}
            >
              {r.emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}