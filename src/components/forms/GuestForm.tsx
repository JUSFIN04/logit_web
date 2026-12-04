'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { z } from 'zod'
import { type GuestField } from '@/lib/discussions'
import { sendJson } from '@/lib/client-json'

export default function GuestForm({ token, fields }: { token: string; fields: GuestField[] }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<string | null>(null)

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const answers = Object.fromEntries(fields.map(field => [field.key, String(values.get(`answer:${field.key}`) ?? '')]))
    setBusy(true)
    setError(null)
    try {
      const result = z.object({ path: z.string().startsWith('/guest/') }).parse(await sendJson(`/api/guest-forms/${token}`, 'POST', {
        code: values.get('code'), display_name: values.get('display_name'), answers,
      }))
      setReceipt(result.path)
      router.push(result.path)
    } catch (error) { setError(error instanceof Error ? error.message : 'Unable to submit') }
    finally { setBusy(false) }
  }

  if (receipt) return <p className="text-blue-700">Submission received. <a href={receipt}>Open your private receipt</a>.</p>
  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-gray-600">Your name is self-reported. The code authorizes this submission; it does not verify your email, phone, or real-world identity. After submitting, save the private receipt link to see host responses without an account.</p>
      {error && <p role="alert" className="text-red-600">{error}</p>}
      <label className="block text-sm">Your name<input name="display_name" required maxLength={200} autoComplete="name" className="block w-full border rounded p-2" /></label>
      <label className="block text-sm">Invitation or shared access code<input name="code" required minLength={8} maxLength={64} pattern="[!-~]{8,64}" autoComplete="off" className="block w-full border rounded p-2" /></label>
      {fields.map(field => <label key={field.key} className="block text-sm">{field.label}{field.required ? ' *' : ''}
        {field.type === 'textarea' ? <textarea name={`answer:${field.key}`} required={field.required} maxLength={5000} rows={4} className="block w-full border rounded p-2" />
          : <input name={`answer:${field.key}`} required={field.required} maxLength={5000} className="block w-full border rounded p-2" />}
      </label>)}
      <button disabled={busy} className="bg-blue-600 text-white rounded px-4 py-2 disabled:opacity-50">{busy ? 'Submitting...' : 'Submit'}</button>
    </form>
  )
}
