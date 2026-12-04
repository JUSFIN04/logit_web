'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import GuestPostsView, { type GuestContent } from '@/components/public/GuestPostsView'

type ShareResponse = {
  content?: GuestContent
  error?: string
  code_required?: boolean
  sign_in_required?: boolean
  hierarchy_available?: boolean
}

async function requestShare(token: string, code?: string) {
  const response = await fetch(`/api/share-links/${encodeURIComponent(token)}/resolve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(code ? { access_code: code } : {}),
    cache: 'no-store',
  })
  return { response, data: await response.json() as ShareResponse }
}

export default function ShareLinkViewer({ token }: { token: string }) {
  const [content, setContent] = useState<GuestContent | null>(null)
  const [accessCode, setAccessCode] = useState('')
  const [requiresCode, setRequiresCode] = useState(false)
  const [signInRequired, setSignInRequired] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [hierarchyAvailable, setHierarchyAvailable] = useState(true)

  function applyResult({ response, data }: Awaited<ReturnType<typeof requestShare>>) {
    if (response.ok && data.content) {
      setContent(data.content)
      setHierarchyAvailable(data.hierarchy_available !== false)
      setRequiresCode(false)
      setSignInRequired(false)
    } else if (data.code_required) {
      setRequiresCode(true)
    } else if (data.sign_in_required) {
      setSignInRequired(true)
    } else {
      setError(data.error ?? 'This share is unavailable.')
    }
    setLoading(false)
  }

  async function resolve(code: string) {
    setLoading(true)
    setError(null)
    try {
      applyResult(await requestShare(token, code))
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to open this share.')
      setLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    requestShare(token).then(result => {
      if (!cancelled) applyResult(result)
    }).catch(error => {
      if (cancelled) return
      setError(error instanceof Error ? error.message : 'Unable to open this share.')
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [token])

  if (content) return <GuestPostsView content={content} shared hierarchyAvailable={hierarchyAvailable} />

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-lg items-center justify-center p-6">
      <section className="w-full rounded-xl border bg-white p-6 shadow-sm">
        <p className="text-xs font-medium uppercase tracking-wide text-gray-600">Logit share</p>
        <h1 className="mt-1 text-xl font-semibold text-gray-900">
          {requiresCode ? 'Enter access code' : signInRequired ? 'Sign-in required' : error ? 'Share unavailable' : 'Opening shared item…'}
        </h1>
        {signInRequired && (
          <Link href={`/sign-in?next=${encodeURIComponent(`/shared/${token}`)}`}
            className="mt-4 inline-block rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white">
            Sign in to view
          </Link>
        )}
        {requiresCode && (
          <form onSubmit={event => { event.preventDefault(); void resolve(accessCode) }} className="mt-4 space-y-3">
            <label className="block text-sm text-gray-700">
              Access code
              <input autoComplete="off" value={accessCode} onChange={event => setAccessCode(event.target.value)}
                className="mt-1 block w-full rounded border px-3 py-2" required />
            </label>
            <button disabled={loading || !accessCode} className="w-full rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
              {loading ? 'Checking…' : 'Open shared item'}
            </button>
          </form>
        )}
        {loading && !requiresCode && <p className="mt-3 text-sm text-gray-600">Loading…</p>}
        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
      </section>
    </main>
  )
}
