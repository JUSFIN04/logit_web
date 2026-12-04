import { createHash, randomBytes } from 'node:crypto'
import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { z } from 'zod'

const EntityTableSchema = z.enum(['folders', 'documents', 'calendars', 'tags'])

const CreateLinkSchema = z.object({
  entity_table: EntityTableSchema,
  entity_id: z.string().uuid(),
  access_code: z.string().trim().min(8).max(128).optional(),
  require_sign_in: z.boolean().default(false),
  expires_at: z.string().datetime({ offset: true }).nullable().optional(),
})

const RevokeLinkSchema = z.object({
  link_id: z.string().uuid(),
})

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = CreateLinkSchema.safeParse(await request.json())
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid input', details: parsed.error.flatten() },
      { status: 400 },
    )
  }

  const token = randomBytes(32).toString('base64url')
  const tokenHash = createHash('sha256').update(token).digest('hex')
  const { error } = await supabase.rpc('create_share_link', {
    p_table: parsed.data.entity_table,
    p_id: parsed.data.entity_id,
    p_token_hash: tokenHash,
    p_access_code: parsed.data.access_code ?? null,
    p_require_sign_in: parsed.data.require_sign_in,
    p_expires_at: parsed.data.expires_at ?? null,
  })

  if (error) {
    const forbidden = error.message.includes('permission')
    return NextResponse.json(
      { error: error.message },
      { status: forbidden ? 403 : 400 },
    )
  }

  return NextResponse.json({
    path: `/shared/${token}`,
  }, { status: 201 })
}

export async function DELETE(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = RevokeLinkSchema.safeParse(await request.json())
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid input', details: parsed.error.flatten() },
      { status: 400 },
    )
  }

  const { error } = await supabase.rpc('revoke_share_link', {
    p_link_id: parsed.data.link_id,
  })
  if (error) {
    return NextResponse.json(
      { error: error.message },
      { status: error.message.includes('permission') ? 403 : 500 },
    )
  }
  return NextResponse.json({ success: true })
}
