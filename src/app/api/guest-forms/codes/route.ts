import { randomBytes } from 'node:crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { GuestCode } from '@/lib/discussions'
import { databaseError, readInput } from '@/lib/api-input'

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const input = await readInput(request, z.object({
    form_id: z.string().uuid(), kind: z.enum(['individual', 'shared']),
    label: z.string().trim().min(1).max(200), code: GuestCode.optional(),
    max_uses: z.number().int().min(1).max(1000),
    expires_at: z.string().datetime({ offset: true }),
  }).refine(value => value.kind !== 'individual' || value.max_uses === 1, { message: 'Individual invitations are single-use' }))
  if (input.response) return input.response
  const code = input.data.code ?? randomBytes(16).toString('base64url')
  const { data, error } = await supabase.rpc('create_guest_form_code', {
    p_form_id: input.data.form_id, p_kind: input.data.kind, p_label: input.data.label,
    p_code: code, p_max_uses: input.data.max_uses, p_expires_at: input.data.expires_at,
  })
  if (error) return databaseError(error)
  return NextResponse.json({ id: data, code }, { status: 201, headers: { 'Cache-Control': 'no-store' } })
}
