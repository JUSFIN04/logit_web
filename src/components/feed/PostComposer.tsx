'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { z } from 'zod'
import { CreateDiscussion, type FeedContext } from '@/lib/discussions'
import { sendJson } from '@/lib/client-json'

export default function PostComposer({ contexts, initialContext }: { contexts: FeedContext[]; initialContext?: FeedContext }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [contextKey, setContextKey] = useState(initialContext ? `${initialContext.table}:${initialContext.id}` : '')
  const context = contexts.find(item => `${item.table}:${item.id}` === contextKey)

  async function publish(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const parsed = CreateDiscussion.safeParse({
      kind: form.get('kind'), title: form.get('title'), body: form.get('body'),
      visibility: context ? 'private' : form.get('visibility'),
      context_table: context?.table ?? null, context_id: context?.id ?? null,
      document_id: form.get('document_id') || null,
    })
    if (!parsed.success) { setError(parsed.error.issues[0].message); return }
    setBusy(true)
    setError(null)
    try {
      const result = z.object({ id: z.string().uuid() }).parse(await sendJson('/api/discussions', 'POST', parsed.data))
      router.push(`/threads/${result.id}`)
      router.refresh()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to publish')
    } finally { setBusy(false) }
  }

  return (
    <section className="bg-white border rounded-xl p-4">
      <button onClick={() => setOpen(!open)} className="text-blue-700 font-medium">{open ? 'Cancel' : '+ Write a thread or blog post'}</button>
      {open && (
        <form onSubmit={publish} className="mt-4 space-y-3">
          {error && <p role="alert" className="text-red-600 text-sm">{error}</p>}
          <label className="block text-sm">Format
            <select name="kind" className="block border rounded p-2 w-full"><option value="thread">Forum thread</option><option value="blog">Blog post</option></select>
          </label>
          <label className="block text-sm">Publish in
            <select value={contextKey} onChange={event => setContextKey(event.target.value)} className="block border rounded p-2 w-full">
              <option value="">Personal / public feed</option>
              {contexts.map(item => <option key={item.id} value={`${item.table}:${item.id}`}>{item.table}: {item.label}</option>)}
            </select>
          </label>
          {context ? <p className="text-xs text-gray-500">Only people with access to this context can read it. Publishing and replying require interaction permission or group membership.</p> : (
            <label className="block text-sm">Audience
              <select name="visibility" className="block border rounded p-2 w-full"><option value="public">All signed-in users</option><option value="private">Only me</option></select>
            </label>
          )}
          <label className="block text-sm">Title<input name="title" required maxLength={200} className="block border rounded p-2 w-full" /></label>
          <label className="block text-sm">Body<textarea name="body" required maxLength={30000} rows={6} className="block border rounded p-2 w-full" /></label>
          <label className="block text-sm">Insert a document (optional)
            <select name="document_id" className="block border rounded p-2 w-full">
              <option value="">No document</option>
              {contexts.filter(item => item.table === 'documents').map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
          <p className="text-xs text-gray-500">Document inserts keep their existing sharing and collaboration permissions.</p>
          <button disabled={busy} className="bg-blue-600 text-white rounded px-4 py-2 disabled:opacity-50">{busy ? 'Publishing...' : 'Publish'}</button>
        </form>
      )}
    </section>
  )
}
