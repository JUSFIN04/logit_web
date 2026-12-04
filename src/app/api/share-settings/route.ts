import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { z } from 'zod'

const EntityTableSchema = z.enum(['folders', 'documents'])

const SettingsSchema = z.object({
  entity_table: EntityTableSchema,
  entity_id: z.string().uuid(),
  inherit_permissions: z.boolean(),
})

export async function GET(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const search = new URL(request.url).searchParams
  const table = EntityTableSchema.safeParse(search.get('table'))
  const id = z.string().uuid().safeParse(search.get('id'))
  if (!table.success || !id.success) {
    return NextResponse.json({ error: 'Invalid table or id' }, { status: 400 })
  }

  const { data, error } = await supabase.rpc('get_entity_inheritance', {
    p_table: table.data,
    p_id: id.data,
  })
  if (error) {
    return NextResponse.json(
      { error: error.message },
      { status: error.message.includes('permission') ? 403 : 500 },
    )
  }
  return NextResponse.json({ inherit_permissions: data })
}

export async function PATCH(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = SettingsSchema.safeParse(await request.json())
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid input', details: parsed.error.flatten() },
      { status: 400 },
    )
  }
  const { error } = await supabase.rpc('set_entity_inheritance', {
    p_table: parsed.data.entity_table,
    p_id: parsed.data.entity_id,
    p_inherit: parsed.data.inherit_permissions,
  })
  if (error) {
    return NextResponse.json(
      { error: error.message },
      { status: error.message.includes('permission') ? 403 : 500 },
    )
  }
  return NextResponse.json({ success: true })
}
