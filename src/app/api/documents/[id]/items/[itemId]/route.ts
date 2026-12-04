import { createClient, createClientWithAccessToken } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { z } from 'zod'

const UpdateItemSchema = z.object({
  type: z.enum([
    'heading',
    'text',
    'callout',
    'quote',
    'divider',
    'image',
    'video',
    'audio',
    'file',
    'link',
    'code',
    'table',
    'checklist',
    'poll',
    'rating',
    'vote',
    'citation',
    'glossary_term',
    'countdown',
    'recurring_marker',
    'calendar_item',
    'invoice',
    'timeline',
    'contract',
  ]).optional(),
  content: z.record(z.string(), z.unknown()).nullable().optional(),
  order_key: z.string().nullable().optional(),
}).refine(
  (value) => value.type !== undefined || value.content !== undefined || value.order_key !== undefined,
  { message: 'At least one field is required' },
)

async function getAuthContext() {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }

  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.access_token) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }

  const db = await createClientWithAccessToken(session.access_token)
  return { user, db }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; itemId: string }> },
) {
  const { id, itemId } = await params
  const auth = await getAuthContext()
  if ('error' in auth) return auth.error

  const { user, db } = auth

  const { data: doc } = await db
    .from('documents')
    .select('id, owner_id')
    .eq('id', id)
    .is('deleted_at', null)
    .single()

  if (!doc) {
    return NextResponse.json({ error: 'Document not found' }, { status: 404 })
  }

  if (doc.owner_id !== user.id) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { data: existingItem } = await db
    .from('document_items')
    .select('id')
    .eq('id', itemId)
    .eq('document_id', id)
    .is('deleted_at', null)
    .single()

  if (!existingItem) {
    return NextResponse.json({ error: 'Item not found' }, { status: 404 })
  }

  const body = await request.json()
  const parsed = UpdateItemSchema.safeParse(body)

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid input', details: parsed.error.flatten() },
      { status: 400 },
    )
  }

  const updates: {
    type?: string
    content?: Record<string, unknown> | null
    order_key?: string | null
  } = {}

  if (parsed.data.type !== undefined) updates.type = parsed.data.type
  if (parsed.data.content !== undefined) updates.content = parsed.data.content
  if (parsed.data.order_key !== undefined) updates.order_key = parsed.data.order_key

  const { error } = await db
    .from('document_items')
    .update(updates)
    .eq('id', itemId)
    .eq('document_id', id)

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

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; itemId: string }> },
) {
  const { id, itemId } = await params
  const auth = await getAuthContext()
  if ('error' in auth) return auth.error

  const { user, db } = auth

  const { data: doc } = await db
    .from('documents')
    .select('id, owner_id')
    .eq('id', id)
    .is('deleted_at', null)
    .single()

  if (!doc) {
    return NextResponse.json({ error: 'Document not found' }, { status: 404 })
  }

  if (doc.owner_id !== user.id) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { error } = await db
    .from('document_items')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', itemId)
    .eq('document_id', id)
    .is('deleted_at', null)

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
