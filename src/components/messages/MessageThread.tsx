'use client'

import { useState, useRef, useEffect } from 'react'

type Profile = {
  id: string
  username: string
  display_name: string | null
  avatar_url: string | null
}

type Message = {
  id: string
  content: string
  sender_id: string
  created_at: string
  edited_at: string | null
  profiles: Profile
}

export default function MessageThread({
  conversationId,
  currentUserId,
  initialMessages,
}: {
  conversationId: string
  currentUserId:  string
  initialMessages: Message[]
}) {
  const [messages, setMessages] = useState<Message[]>(initialMessages)
  const [content,  setContent]  = useState('')
  const [sending,  setSending]  = useState(false)
  const [error,    setError]    = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  // scroll to bottom when messages change
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  async function handleSend(e: React.FormEvent) {
    e.preventDefault()
    if (!content.trim()) return

    setSending(true)
    setError(null)

    const res = await fetch(
      `/api/conversations/${conversationId}/messages`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: content.trim() }),
      }
    )

    const data = await res.json()

    if (!res.ok) {
      setError(data.error || 'Failed to send message')
      setSending(false)
      return
    }

    setMessages(prev => [...prev, data])
    setContent('')
    setSending(false)
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend(e as unknown as React.FormEvent)
    }
  }

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* message list */}
      <div className="flex-1 overflow-y-auto p-6 space-y-4">
        {messages.length === 0 ? (
          <p className="text-center text-gray-400 text-sm py-8">
            No messages yet. Say hello!
          </p>
        ) : (
          messages.map(msg => {
            const isOwn = msg.sender_id === currentUserId
            return (
              <div
                key={msg.id}
                className={`flex gap-3 ${isOwn ? 'flex-row-reverse' : ''}`}
              >
                {/* avatar */}
                <div className={`
                  w-8 h-8 rounded-full shrink-0 flex items-center
                  justify-center text-xs font-bold
                  ${isOwn
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-200 text-gray-600'}
                `}>
                  {(msg.profiles?.display_name || msg.profiles?.username)
                    ?.[0]?.toUpperCase()}
                </div>

                {/* bubble */}
                <div className={`
                  max-w-xs lg:max-w-md
                  ${isOwn ? 'items-end' : 'items-start'}
                  flex flex-col gap-1
                `}>
                  {!isOwn && (
                    <span className="text-xs text-gray-400 px-1">
                      {msg.profiles?.display_name || msg.profiles?.username}
                    </span>
                  )}
                  <div className={`
                    px-4 py-2 rounded-2xl text-sm
                    ${isOwn
                      ? 'bg-blue-600 text-white rounded-tr-sm'
                      : 'bg-white border text-gray-900 rounded-tl-sm'}
                  `}>
                    {msg.content}
                    {msg.edited_at && (
                      <span className={`
                        text-xs ml-2
                        ${isOwn ? 'text-blue-200' : 'text-gray-400'}
                      `}>
                        (edited)
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-gray-400 px-1">
                    {new Date(msg.created_at).toLocaleTimeString([], {
                      hour: '2-digit', minute: '2-digit'
                    })}
                  </span>
                </div>
              </div>
            )
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* input */}
      <div className="shrink-0 bg-white border-t p-4">
        {error && (
          <p className="text-red-600 text-sm mb-2">{error}</p>
        )}
        <form onSubmit={handleSend} className="flex gap-3">
          <textarea
            value={content}
            onChange={e => setContent(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Message... (Enter to send, Shift+Enter for new line)"
            rows={1}
            className="flex-1 border border-gray-200 rounded-xl
                       px-4 py-2 text-sm focus:outline-none
                       focus:ring-2 focus:ring-blue-500
                       resize-none"
          />
          <button
            type="submit"
            disabled={sending || !content.trim()}
            className="bg-blue-600 text-white px-4 py-2 rounded-xl
                       text-sm font-medium hover:bg-blue-700
                       disabled:opacity-50 transition-colors shrink-0"
          >
            {sending ? '...' : 'Send'}
          </button>
        </form>
      </div>
    </div>
  )
}