import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { z } from 'zod'

const EntityTableSchema = z.enum(['folders', 'documents', 'calendars', 'tags'])
const PrincipalTypeSchema = z.enum(['user', 'group'])

const ShareSchema = z.object({
  entity_table: EntityTableSchema,
  entity_id: z.string().uuid(),
  principal_type: PrincipalTypeSchema,
  principal: z.string().trim().min(1),
  role: z.enum(['viewer', 'editor', 'admin']),
  can_interact: z.boolean().default(false),
  can_moderate: z.boolean().default(false),
  expires_at: z.string().datetime({ offset: true }).nullable().optional(),
})

const RevokeSchema = z.object({
  entity_table: EntityTableSchema,
  entity_id: z.string().uuid(),
  principal_type: PrincipalTypeSchema,
  principal_id: z.string().uuid(),
})

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = ShareSchema.safeParse(await request.json())
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid input', details: parsed.error.flatten() },
      { status: 400 },
    )
  }

  let principalId: string
  let label: string
  if (parsed.data.principal_type === 'user') {
    const { data: profile, error } = await supabase
      .from('profiles')
      .select('id, username')
      .eq('username', parsed.data.principal.toLowerCase())
      .maybeSingle()
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    if (!profile) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }
    principalId = profile.id
    label = `@${profile.username}`
  } else {
    const { data: group, error } = await supabase
      .from('groups')
      .select('id, name, slug')
      .eq('slug', parsed.data.principal.toLowerCase())
      .is('deleted_at', null)
      .maybeSingle()
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    if (!group) {
      return NextResponse.json({ error: 'Group not found or not visible to you' }, { status: 404 })
    }
    principalId = group.id
    label = group.name
  }

  const { error } = await supabase.rpc('share_entity_capability', {
    p_table: parsed.data.entity_table,
    p_id: parsed.data.entity_id,
    p_principal_type: parsed.data.principal_type,
    p_principal_id: principalId,
    p_role: parsed.data.role,
    p_can_interact: parsed.data.can_interact,
    p_can_moderate: parsed.data.can_moderate,
    p_expires_at: parsed.data.expires_at ?? null,
  })

  if (error) {
    const forbidden = error.message.includes('permission')
    return NextResponse.json(
      { error: error.message },
      { status: forbidden ? 403 : 400 },
    )
  }

  return NextResponse.json({ success: true, shared_with: label })
}

export async function DELETE(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = RevokeSchema.safeParse(await request.json())
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid input', details: parsed.error.flatten() },
      { status: 400 },
    )
  }

  const { error } = await supabase.rpc('revoke_entity_access', {
    p_table: parsed.data.entity_table,
    p_id: parsed.data.entity_id,
    p_principal_type: parsed.data.principal_type,
    p_principal_id: parsed.data.principal_id,
  })
  if (error) {
    return NextResponse.json(
      { error: error.message },
      { status: error.message.includes('permission') ? 403 : 500 },
    )
  }

  return NextResponse.json({ success: true })
}
