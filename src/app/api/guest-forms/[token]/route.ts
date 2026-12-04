import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { BearerToken, GuestCode } from '@/lib/discussions'
import { databaseError, readInput } from '@/lib/api-input'
import { hashBearerToken, newBearerToken } from '@/lib/bearer-tokens'

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!BearerToken.safeParse(token).success) return NextResponse.json({ error: 'Invalid form link' }, { status: 404 })
  const input = await readInput(request, z.object({
    code: GuestCode, display_name: z.string().trim().min(1).max(200),
    answers: z.record(z.string().max(40), z.string().max(5000)).refine(value => Object.keys(value).length <= 20),
  }))
  if (input.response) return input.response
  const supabase = await createClient()
  const receipt = newBearerToken()
  const { data, error } = await supabase.rpc('submit_guest_form', {
    p_token_hash: hashBearerToken(token), p_code: input.data.code,
    p_display_name: input.data.display_name, p_answers: input.data.answers,
    p_receipt_hash: hashBearerToken(receipt),
  })
  if (error) return databaseError(error)
  const result = z.union([
    z.object({ error: z.string(), status: z.union([z.literal(400), z.literal(403), z.literal(404), z.literal(429)]) }),
    z.object({ id: z.string().uuid() }),
  ]).parse(data)
  if ('error' in result) return NextResponse.json({ error: result.error }, {
    status: result.status, headers: result.status === 429 ? { 'Retry-After': '600', 'Cache-Control': 'no-store' } : { 'Cache-Control': 'no-store' },
  })
  return NextResponse.json({ path: `/guest/${receipt}` }, { status: 201, headers: { 'Cache-Control': 'no-store' } })
}
