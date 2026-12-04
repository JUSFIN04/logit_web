'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { sendJson } from '@/lib/client-json'

export type ThreadReply = {
  id: string; author_id: string; parent_id: string | null; body: string; created_at: string;
  deleted_at: string | null; author: string | null
}

export default function ThreadDiscussion({
  post, replies, currentUserId, canReply, canManage,
}: {
  post: { id: string; title: string; body: string; author_id: string; is_locked: boolean };
  replies: ThreadReply[]; currentUserId: string; canReply: boolean; canManage: boolean
}) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const [replyTo, setReplyTo] = useState<ThreadReply | null>(null)
  const [body, setBody] = useState('')
  const byId = new Map(replies.map(reply => [reply.id, reply]))

  async function action(url: string, method: string, value: unknown, after?: () => void) {
    setBusy(true)
    setError(null)
    try {
      await sendJson(url, method, value)
      after?.()
      router.refresh()
    } catch (error) { setError(error instanceof Error ? error.message : 'Unable to save changes') }
    finally { setBusy(false) }
  }

  function depth(reply: ThreadReply) {
    let level = 0
    let parent = reply.parent_id
    const seen = new Set<string>([reply.id])
    while (parent && byId.has(parent) && !seen.has(parent) && level < 6) {
      seen.add(parent)
      level++
      parent = byId.get(parent)?.parent_id ?? null
    }
    return level
  }

  return (
    <div className="space-y-4">
      {error && <p role="alert" className="text-red-600 bg-white border rounded p-3">{error}</p>}
      {canManage && <div className="flex flex-wrap gap-3 text-sm">
        {post.author_id === currentUserId && <button disabled={busy} onClick={() => setEditing(!editing)} className="text-blue-700">Edit post</button>}
        <button disabled={busy} onClick={() => void action('/api/discussions', 'PATCH', { id: post.id, action: post.is_locked ? 'unlock' : 'lock' })} className="text-blue-700">{post.is_locked ? 'Unlock replies' : 'Lock replies'}</button>
        <button disabled={busy} onClick={() => {
          if (window.confirm('Remove this post and hide its discussion?')) void action('/api/discussions', 'PATCH', { id: post.id, action: 'delete' }, () => router.push('/feed'))
        }} className="text-red-600">Remove post</button>
      </div>}
      {editing && <form onSubmit={event => {
        event.preventDefault()
        const values = new FormData(event.currentTarget)
        void action('/api/discussions', 'PATCH', { id: post.id, action: 'edit', title: values.get('title'), body: values.get('body') }, () => setEditing(false))
      }} className="bg-white border rounded-xl p-4 space-y-3">
        <label className="block text-sm">Title<input name="title" defaultValue={post.title} required maxLength={200} className="block border rounded w-full p-2" /></label>
        <label className="block text-sm">Body<textarea name="body" defaultValue={post.body} required maxLength={30000} rows={8} className="block border rounded w-full p-2" /></label>
        <button disabled={busy} className="bg-blue-600 text-white rounded px-3 py-2">Save post</button>
      </form>}
      <h2 className="font-semibold text-lg">Discussion</h2>
      {replies.length === 0 && <p className="text-sm text-gray-500">No replies yet.</p>}
      {replies.map(reply => <article key={reply.id} id={`reply-${reply.id}`} style={{ marginLeft: `${depth(reply) * 12}px` }} className="bg-white border-l-2 border rounded-lg p-4 space-y-2">
        <div className="text-xs text-gray-500">{reply.author ?? 'Member'} · <time dateTime={reply.created_at}>{new Date(reply.created_at).toLocaleString()}</time></div>
        {reply.parent_id && <p className="text-xs text-gray-500">Replying to {byId.get(reply.parent_id)?.author ?? 'an earlier reply'}</p>}
        <p className="whitespace-pre-wrap break-words text-sm">{reply.body}</p>
        {!reply.deleted_at && <div className="flex gap-3 text-xs">
          {canReply && <button onClick={() => { setReplyTo(reply); document.getElementById('reply-form')?.scrollIntoView({ behavior: 'smooth' }) }} className="text-blue-700">Reply</button>}
          {(canManage || reply.author_id === currentUserId) && <button disabled={busy} onClick={() => {
            if (window.confirm('Remove this reply?')) void action(`/api/discussions/${post.id}/replies`, 'DELETE', { reply_id: reply.id })
          }} className="text-red-600">Remove</button>}
        </div>}
      </article>)}
      {canReply ? <form id="reply-form" onSubmit={event => {
        event.preventDefault()
        void action(`/api/discussions/${post.id}/replies`, 'POST', { body, parent_id: replyTo?.id ?? null }, () => { setBody(''); setReplyTo(null) })
      }} className="bg-white border rounded-xl p-4 space-y-3">
        {replyTo && <p className="text-sm">Replying to {replyTo.author ?? 'Member'} <button type="button" onClick={() => setReplyTo(null)} className="text-blue-700 ml-2">Cancel reply target</button></p>}
        <label className="block text-sm">Your reply<textarea value={body} onChange={event => setBody(event.target.value)} required maxLength={10000} rows={4} className="block border rounded p-2 w-full" /></label>
        <button disabled={busy || !body.trim()} className="bg-blue-600 text-white rounded px-4 py-2 disabled:opacity-50">{busy ? 'Saving...' : 'Post reply'}</button>
      </form> : <p className="text-sm text-gray-500">{post.is_locked ? 'This discussion is locked.' : 'You have read-only access. Interaction permission or group membership is required to reply.'}</p>}
    </div>
  )
}
