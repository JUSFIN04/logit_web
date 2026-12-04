import { createClient, createClientWithAccessToken } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { z } from 'zod'

const UpdateDocumentSchema = z.object({
  folder_id: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(1).max(500).optional(),
  description: z.string().max(2000).nullable().optional(),
  visibility: z.enum(['private', 'restricted', 'unlisted', 'public']).optional(),
}).refine(
  (value) => value.folder_id !== undefined || value.title !== undefined || value.description !== undefined || value.visibility !== undefined,
  { message: 'At least one field is required' },
)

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
  const parsed = UpdateDocumentSchema.safeParse(body)

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid input', details: parsed.error.flatten() },
      { status: 400 },
    )
  }

  const { data: existing } = await db
    .from('documents')
    .select('id')
    .eq('id', id)
    .eq('owner_id', user.id)
    .is('deleted_at', null)
    .single()

  if (!existing) {
    return NextResponse.json({ error: 'Document not found' }, { status: 404 })
  }

  const updates: {
    folder_id?: string | null
    title?: string
    description?: string | null
    visibility?: 'private' | 'restricted' | 'unlisted' | 'public'
  } = {}
  if (parsed.data.folder_id !== undefined) updates.folder_id = parsed.data.folder_id
  if (parsed.data.title !== undefined) updates.title = parsed.data.title
  if (parsed.data.description !== undefined) updates.description = parsed.data.description
  if (parsed.data.visibility !== undefined) updates.visibility = parsed.data.visibility

  const { error } = await db
    .from('documents')
    .update(updates)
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
