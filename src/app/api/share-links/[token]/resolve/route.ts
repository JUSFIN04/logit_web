import { createHash } from 'node:crypto'
import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { z } from 'zod'

const ResolveSchema = z.object({
  access_code: z.string().trim().max(128).optional(),
})

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params
  if (!/^[A-Za-z0-9_-]{40,50}$/.test(token)) {
    return NextResponse.json({ error: 'Share link is unavailable' }, { status: 404 })
  }

  const parsed = ResolveSchema.safeParse(await request.json())
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid input', details: parsed.error.flatten() },
      { status: 400 },
    )
  }

  const tokenHash = createHash('sha256').update(token).digest('hex')

  const supabase = await createClient()
  let { data, error } = await supabase.rpc('resolve_share_link_hierarchy', {
    p_token_hash: tokenHash,
    p_access_code: parsed.data.access_code ?? null,
  })
  let hierarchyAvailable = true
  if (error?.code === 'PGRST202') {
    console.error('Shared folder hierarchy migration is not installed:', error.message)
    hierarchyAvailable = false
    ;({ data, error } = await supabase.rpc('resolve_share_link', {
      p_token_hash: tokenHash,
      p_access_code: parsed.data.access_code ?? null,
    }))
  }
  if (error) {
    return NextResponse.json({ error: 'Unable to resolve share link' }, { status: 500 })
  }

  const result = data as { status?: string; content?: unknown }
  if (result.status === 'ok') {
    return NextResponse.json({ content: result.content, hierarchy_available: hierarchyAvailable })
  }
  if (result.status === 'code_required') {
    return NextResponse.json({ error: 'Access code required', code_required: true }, { status: 401 })
  }
  if (result.status === 'sign_in_required') {
    return NextResponse.json({ error: 'Sign in to view this share', sign_in_required: true }, { status: 401 })
  }
  if (result.status === 'invalid_code') {
    return NextResponse.json({ error: 'Incorrect access code' }, { status: 401 })
  }
  if (result.status === 'rate_limited') {
    return NextResponse.json({ error: 'Too many attempts. Try again in 10 minutes.' }, { status: 429 })
  }
  return NextResponse.json({ error: 'Share link is unavailable' }, { status: 404 })
}
