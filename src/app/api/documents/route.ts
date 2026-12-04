import { createClient, createClientWithAccessToken } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { z } from 'zod'

const CreateDocumentSchema = z.object({
  title:       z.string().min(1).max(500).trim(),
  folder_id:   z.string().uuid().nullable().optional(),
  visibility:  z.enum(['private','restricted','unlisted','public'])
               .default('private'),
  description: z.string().max(2000).optional(),
})

export async function POST(request: Request) {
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

  const body   = await request.json()
  const parsed = CreateDocumentSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid input', details: parsed.error.flatten() },
      { status: 400 }
    )
  }

  // resolve folder: use provided, or fall back to "My Documents"
  let folderId = parsed.data.folder_id ?? null

  if (!folderId) {
    const { data: defaultFolder } = await db
      .from('folders')
      .select('id')
      .eq('owner_id', user.id)
      .eq('name', 'My Documents')
      .is('deleted_at', null)
      .single()

    folderId = defaultFolder?.id ?? null
  }

  const documentId = crypto.randomUUID()

  const { error } = await db
    .from('documents')
    .insert({
      id:          documentId,
      title:       parsed.data.title,
      folder_id:   folderId,
      owner_id:    user.id,
      visibility:  parsed.data.visibility,
      description: parsed.data.description,
    })

  if (error) {
    if (error.code === '42501') {
      return NextResponse.json(
        { error: 'Forbidden by RLS policy', detail: error.message },
        { status: 403 }
      )
    }
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ ok: true, id: documentId }, { status: 201 })
}

export async function GET(request: Request) {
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

  const { searchParams } = new URL(request.url)
  const folderId = searchParams.get('folder_id')

  let query = db
    .from('documents')
    .select('*')
    .is('deleted_at', null)
    .order('created_at', { ascending: false })

  if (folderId) {
    query = query.eq('folder_id', folderId)
  }

  const { data, error } = await query
  if (error) {
    if (error.code === '42501') {
      return NextResponse.json(
        { error: 'Forbidden by RLS policy', detail: error.message },
        { status: 403 }
      )
    }
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json(data ?? [])
}