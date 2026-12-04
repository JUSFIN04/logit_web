import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { GuestFields } from '@/lib/discussions'
import GuestFormManager from '@/components/forms/GuestFormManager'
import DatabaseUpgradeNotice, { isMissingPublishingSchema } from '@/components/feed/DatabaseUpgradeNotice'

const FormRow = z.object({ id: z.string().uuid(), title: z.string(), description: z.string(), fields: GuestFields, is_open: z.boolean() })
const CodeRow = z.object({ id: z.string().uuid(), kind: z.enum(['individual', 'shared']), label: z.string(), max_uses: z.number(), uses: z.number(), expires_at: z.string(), revoked_at: z.string().nullable() })
const SubmissionRow = z.object({
  id: z.string().uuid(), code_id: z.string().uuid(), display_name: z.string(), answers: z.record(z.string(), z.string()),
  verification_method: z.string(), status: z.string(), host_response: z.string(), created_at: z.string(),
})

export default async function FormsPanel({ query }: { query: { form?: string; page?: string } }) {
  const parsed = z.object({ form: z.string().uuid().optional(), page: z.coerce.number().int().min(0).max(1000).default(0) }).safeParse(query)
  if (!parsed.success) notFound()
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) redirect('/sign-in?next=/forms')
  const { data, error } = await db.from('guest_forms').select('id, title, description, fields, is_open')
    .eq('owner_id', user.id).order('created_at', { ascending: false }).limit(100)
  if (error) {
    console.error('Unable to load guest forms:', error)
    if (isMissingPublishingSchema(error)) return (
      <DatabaseUpgradeNotice />
    )
    throw new Error(`Unable to load forms: ${error.message}`)
  }
  const forms = z.array(FormRow).parse(data)
  let selected = forms.find(form => form.id === parsed.data.form) ?? (parsed.data.form ? null : forms[0] ?? null)
  if (parsed.data.form && !selected) {
    const result = await db.from('guest_forms').select('id, title, description, fields, is_open').eq('id', parsed.data.form).maybeSingle()
    if (result.error) throw new Error(result.error.message)
    if (!result.data) notFound()
    selected = FormRow.parse(result.data)
    forms.unshift(selected)
  }
  const [codes, submissions] = selected ? await Promise.all([
    db.from('guest_form_codes').select('id, kind, label, max_uses, uses, expires_at, revoked_at').eq('form_id', selected.id).order('created_at', { ascending: false }),
    db.from('guest_form_submissions').select('id, code_id, display_name, answers, verification_method, status, host_response, created_at')
      .eq('form_id', selected.id).order('created_at', { ascending: false }).order('id').range(parsed.data.page * 30, parsed.data.page * 30 + 30),
  ]) : [{ data: [], error: null }, { data: [], error: null }]
  if (codes.error) throw new Error(codes.error.message)
  if (submissions.error) throw new Error(submissions.error.message)
  const rows = z.array(SubmissionRow).parse(submissions.data)

  return (
    <section className="space-y-5">
        <h1 className="text-2xl font-semibold">Guest forms and response dashboard</h1>
        <GuestFormManager forms={forms} selected={selected} codes={z.array(CodeRow).parse(codes.data)} submissions={rows.slice(0, 30)}
          defaultExpiry={new Date(new Date().getTime() + 7 * 86400000).toISOString().slice(0, 16)} />
        {selected && <nav aria-label="Submission pagination" className="flex gap-4 text-blue-700">
          {parsed.data.page > 0 && <Link href={`/dashboard?tab=forms&form=${selected.id}&page=${parsed.data.page - 1}`}>Newer</Link>}
          {rows.length > 30 && parsed.data.page < 1000 && <Link href={`/dashboard?tab=forms&form=${selected.id}&page=${parsed.data.page + 1}`}>Older</Link>}
        </nav>}
    </section>
  )
}
