import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { GuestFields } from '@/lib/discussions'
import { databaseError, readInput } from '@/lib/api-input'
import { hashBearerToken, newBearerToken } from '@/lib/bearer-tokens'

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const input = await readInput(request, z.object({
    title: z.string().trim().min(1).max(200), description: z.string().max(3000), fields: GuestFields,
  }))
  if (input.response) return input.response
  const token = newBearerToken()
  const { data, error } = await supabase.rpc('create_guest_form', {
    p_title: input.data.title, p_description: input.data.description,
    p_fields: input.data.fields, p_token_hash: hashBearerToken(token),
  })
  if (error) return databaseError(error)
  return NextResponse.json({ id: data, path: `/forms/${token}` }, { status: 201 })
}

export async function PATCH(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const input = await readInput(request, z.object({
    form_id: z.string().uuid(), action: z.enum(['open', 'close', 'revoke', 'review']),
    id: z.string().uuid().optional(), response: z.string().max(5000).default(''),
  }).refine(value => !['revoke', 'review'].includes(value.action) || Boolean(value.id), { message: 'An item ID is required' }))
  if (input.response) return input.response
  const { error } = await supabase.rpc('manage_guest_form', {
    p_form_id: input.data.form_id, p_action: input.data.action,
    p_id: input.data.id ?? null, p_response: input.data.response,
  })
  if (error) return databaseError(error)
  return NextResponse.json({ success: true })
}
