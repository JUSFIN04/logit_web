import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { z } from 'zod'

const ShareSchema = z.object({
  entity_table: z.enum(['folders','documents']),
  entity_id: z.string().uuid(),
  username: z.string().min(1),
  role: z.enum(['viewer','editor','admin']),
})

export async function POST(request: Request) {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = await request.json()
  const parsed = ShareSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid input', details: parsed.error.flatten() },
      { status: 400 }
    )
  }

  // look up the user being shared with
  const { data: targetProfile } = await supabase
    .from('profiles')
    .select('id, username')
    .eq('username', parsed.data.username.toLowerCase())
    .single()

  if (!targetProfile) {
    return NextResponse.json(
      { error: `No user found with username "${parsed.data.username}"` },
      { status: 404 }
    )
  }

  // use the share_entity function
  const { data, error } = await supabase
    .rpc('share_entity', {
      p_table: parsed.data.entity_table,
      p_id: parsed.data.entity_id,
      p_user_id: targetProfile.id,
      p_role: parsed.data.role,
      p_expires_at: null,
    })

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({
    success: true,
    shared_with: targetProfile.username,
    role: parsed.data.role,
  })
}