import { createClient, createClientWithAccessToken } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { z } from 'zod'

const UpdateFolderSchema = z.object({
  name: z.string().trim().min(1).max(255),
})

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.access_token) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const db = await createClientWithAccessToken(session.access_token)

  const body = await request.json()
  const parsed = UpdateFolderSchema.safeParse(body)

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid input', details: parsed.error.flatten() },
      { status: 400 },
    )
  }

  const { data: existing } = await db
    .from('folders')
    .select('id')
    .eq('id', id)
    .eq('owner_id', user.id)
    .is('deleted_at', null)
    .single()

  if (!existing) {
    return NextResponse.json({ error: 'Folder not found' }, { status: 404 })
  }

  const { error } = await db
    .from('folders')
    .update({ name: parsed.data.name })
    .eq('id', id)
    .eq('owner_id', user.id)

  if (error) {
    if (error.code === '42501') {
      return NextResponse.json(
        { error: 'Forbidden by RLS policy', detail: error.message },
        { status: 403 },
      )
    }
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
