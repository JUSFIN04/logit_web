'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { z } from 'zod'
import { type GuestField, verificationLabel } from '@/lib/discussions'
import { sendJson } from '@/lib/client-json'

export type ManagedForm = {
  id: string; title: string; description: string; fields: GuestField[]; is_open: boolean
}
export type ManagedCode = {
  id: string; kind: 'individual' | 'shared'; label: string; max_uses: number; uses: number;
  expires_at: string; revoked_at: string | null
}
export type ManagedSubmission = {
  id: string; code_id: string; display_name: string; answers: Record<string, string>; verification_method: string;
  status: string; host_response: string; created_at: string
}

export default function GuestFormManager({ forms, selected, codes, submissions, defaultExpiry }: {
  forms: ManagedForm[]; selected: ManagedForm | null; codes: ManagedCode[];
  submissions: ManagedSubmission[]; defaultExpiry: string
}) {
  const router = useRouter()
  const [fields, setFields] = useState<GuestField[]>([{ key: 'message', label: 'Message', type: 'textarea', required: true }])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [formUrl, setFormUrl] = useState<string | null>(null)
  const [newCode, setNewCode] = useState<{ formId: string; code: string } | null>(null)
  const [codeKind, setCodeKind] = useState('individual')

  async function save(url: string, method: string, payload: unknown, after?: (value: unknown) => void) {
    setBusy(true)
    setError(null)
    try {
      after?.(await sendJson(url, method, payload))
      router.refresh()
    } catch (error) { setError(error instanceof Error ? error.message : 'Unable to save') }
    finally { setBusy(false) }
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-gray-600">Guests do not need accounts. Individual invitation codes identify a host-issued invitation; shared codes only authorize access. Names are self-reported. Email/SMS contact verification and delivery are not enabled in this stage.</p>
      {error && <p role="alert" className="text-red-600 border rounded p-3">{error}</p>}
      {formUrl && <section className="bg-blue-50 border rounded p-4 space-y-2">
        <p className="text-sm font-semibold">Save this form link now. It cannot be recovered later.</p>
        <a href={formUrl} className="text-blue-700 break-all">{formUrl}</a>
        <p className="text-xs">Distribute a code separately. Closing the form disables submissions.</p>
      </section>}
      <details className="bg-white border rounded-xl p-4">
        <summary className="cursor-pointer font-semibold">Create a guest form</summary>
        <form onSubmit={event => {
          event.preventDefault()
          const values = new FormData(event.currentTarget)
          void save('/api/guest-forms', 'POST', { title: values.get('title'), description: values.get('description'), fields }, data => {
            const result = z.object({ id: z.string().uuid(), path: z.string().startsWith('/forms/') }).parse(data)
            setFormUrl(new URL(result.path, window.location.origin).href)
            router.push(`/dashboard?tab=forms&form=${result.id}`)
          })
        }} className="mt-4 space-y-3">
          <label className="block text-sm">Title<input name="title" required maxLength={200} className="block border rounded p-2 w-full" /></label>
          <label className="block text-sm">Instructions<textarea name="description" maxLength={3000} className="block border rounded p-2 w-full" /></label>
          <fieldset className="space-y-2"><legend className="font-medium text-sm mb-2">Questions</legend>
            {fields.map((field, index) => <div key={field.key} className="flex flex-wrap gap-2 items-center border rounded p-2">
              <input aria-label={`Question ${index + 1}`} value={field.label} required maxLength={200}
                onChange={event => setFields(fields.map((item, i) => i === index ? { ...item, label: event.target.value } : item))} className="border rounded p-2 flex-1" />
              <select aria-label={`Question ${index + 1} type`} value={field.type} onChange={event => setFields(fields.map((item, i) => i === index ? { ...item, type: event.target.value === 'text' ? 'text' : 'textarea' } : item))} className="border rounded p-2">
                <option value="text">Short text</option><option value="textarea">Long text</option>
              </select>
              <label className="text-sm"><input type="checkbox" checked={field.required} onChange={event => setFields(fields.map((item, i) => i === index ? { ...item, required: event.target.checked } : item))} /> Required</label>
              <button type="button" disabled={fields.length === 1} onClick={() => setFields(fields.filter((_, i) => i !== index))} className="text-red-600 text-sm">Remove</button>
            </div>)}
            <button type="button" disabled={fields.length >= 20} onClick={() => {
              let suffix = 1
              while (fields.some(field => field.key === `question_${suffix}`)) suffix++
              setFields([...fields, { key: `question_${suffix}`, label: '', type: 'text', required: false }])
            }} className="text-blue-700 text-sm">+ Add question (maximum 20)</button>
          </fieldset>
          <button disabled={busy} className="bg-blue-600 text-white rounded px-4 py-2 disabled:opacity-50">Create form</button>
        </form>
      </details>
      <nav aria-label="Managed forms" className="flex flex-wrap gap-2">
        {forms.map(form => <Link key={form.id} href={`/dashboard?tab=forms&form=${form.id}`} aria-current={selected?.id === form.id ? 'page' : undefined}
          className={`border rounded px-3 py-2 text-sm ${selected?.id === form.id ? 'bg-blue-600 text-white' : 'bg-white'}`}>{form.title}</Link>)}
      </nav>
      {selected && <>
        <section className="bg-white border rounded-xl p-4 space-y-3">
          <div className="flex justify-between gap-3"><h2 className="text-xl font-semibold">{selected.title}</h2>
            <button disabled={busy} onClick={() => void save('/api/guest-forms', 'PATCH', { form_id: selected.id, action: selected.is_open ? 'close' : 'open' })} className="text-blue-700 text-sm">{selected.is_open ? 'Close form' : 'Reopen form'}</button>
          </div>
          <p className="text-sm text-gray-500">{selected.is_open ? 'Accepting submissions' : 'Closed'}</p>
          <form key={selected.id} onSubmit={event => {
            event.preventDefault()
            const values = new FormData(event.currentTarget)
            const expires = String(values.get('expires_at'))
            void save('/api/guest-forms/codes', 'POST', {
              form_id: selected.id, kind: codeKind, label: values.get('label'),
              code: values.get('code') || undefined, max_uses: codeKind === 'individual' ? 1 : Number(values.get('max_uses')),
              expires_at: new Date(expires).toISOString(),
            }, data => setNewCode({ formId: selected.id, code: z.object({ code: z.string() }).parse(data).code }))
          }} className="space-y-3 border-t pt-3">
            <h3 className="font-semibold">Generate or supply an access code</h3>
            <label className="block text-sm">Code type<select value={codeKind} onChange={event => setCodeKind(event.target.value)} className="block border rounded p-2 w-full"><option value="individual">Individual invitation (single-use)</option><option value="shared">Shared form access code</option></select></label>
            <label className="block text-sm">{codeKind === 'individual' ? 'Invitation label (host-assigned)' : 'Code label'}<input name="label" required maxLength={200} className="block border rounded p-2 w-full" /></label>
            <label className="block text-sm">Your code (leave blank to generate)<input name="code" autoComplete="off" minLength={8} maxLength={64} pattern="[!-~]{8,64}" className="block border rounded p-2 w-full" /></label>
            {codeKind === 'shared' && <label className="block text-sm">Maximum submissions<input name="max_uses" type="number" min={1} max={1000} defaultValue={100} required className="block border rounded p-2 w-full" /></label>}
            <label className="block text-sm">Expires (your local time)<input name="expires_at" type="datetime-local" defaultValue={defaultExpiry} required className="block border rounded p-2 w-full" /></label>
            <button disabled={busy} className="bg-blue-600 text-white rounded px-4 py-2 disabled:opacity-50">Create code</button>
          </form>
          {newCode?.formId === selected.id && <p className="bg-blue-50 rounded p-3 text-sm">Save this code now (shown only here): <code className="break-all font-bold">{newCode.code}</code></p>}
          <ul className="space-y-2">{codes.map(code => <li key={code.id} className="border rounded p-3 flex justify-between gap-3 text-sm">
            <div><p className="font-medium">{code.label} · {code.kind}</p><p className="text-xs text-gray-500">{code.uses}/{code.max_uses} used · Expires {new Date(code.expires_at).toLocaleString()}{code.revoked_at ? ' · Revoked' : ''}</p></div>
            {!code.revoked_at && <button disabled={busy} onClick={() => void save('/api/guest-forms', 'PATCH', { form_id: selected.id, action: 'revoke', id: code.id })} className="text-red-600">Revoke</button>}
          </li>)}</ul>
        </section>
        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Guest submissions</h2>
          {submissions.length === 0 && <p className="text-sm text-gray-500">No submissions yet.</p>}
          {submissions.map(submission => <article key={submission.id} className="bg-white border rounded-xl p-4 space-y-3">
            <h3 className="font-semibold">{submission.display_name} <span className="text-xs font-normal text-gray-500">(self-reported name)</span></h3>
            <p className="text-xs text-gray-600">{verificationLabel(submission.verification_method)}</p>
            <p className="text-xs text-gray-500">Host code label: {codes.find(code => code.id === submission.code_id)?.label ?? 'Earlier code'} · {new Date(submission.created_at).toLocaleString()} · {submission.status}</p>
            <dl className="space-y-2 text-sm">{selected.fields.map(field => <div key={field.key}><dt className="font-medium">{field.label}</dt><dd className="whitespace-pre-wrap break-words">{submission.answers[field.key] || '(No answer)'}</dd></div>)}</dl>
            <form onSubmit={event => {
              event.preventDefault()
              void save('/api/guest-forms', 'PATCH', { form_id: selected.id, action: 'review', id: submission.id, response: new FormData(event.currentTarget).get('response') })
            }} className="space-y-2">
              <label className="block text-sm">Response visible on the guest&apos;s private receipt page<textarea name="response" maxLength={5000} defaultValue={submission.host_response} className="block border rounded p-2 w-full" /></label>
              <button disabled={busy} className="text-blue-700 text-sm">Save response / mark reviewed</button>
            </form>
          </article>)}
        </section>
      </>}
    </div>
  )
}
