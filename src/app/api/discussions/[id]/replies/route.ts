import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { databaseError, readInput } from '@/lib/api-input'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Invalid post ID' }, { status: 400 })
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const input = await readInput(request, z.object({
    body: z.string().trim().min(1).max(10000), parent_id: z.string().uuid().nullable().default(null),
  }))
  if (input.response) return input.response
  const { data, error } = await supabase.rpc('reply_to_discussion', {
    p_post_id: id, p_body: input.data.body, p_parent_id: input.data.parent_id,
  })
  if (error) return databaseError(error)
  return NextResponse.json({ id: data }, { status: 201 })
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Invalid post ID' }, { status: 400 })
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const input = await readInput(request, z.object({ reply_id: z.string().uuid() }))
  if (input.response) return input.response
  const { data: reply, error: readError } = await supabase.from('discussion_replies')
    .select('id').eq('id', input.data.reply_id).eq('post_id', id).maybeSingle()
  if (readError) return databaseError(readError)
  if (!reply) return NextResponse.json({ error: 'Reply not found' }, { status: 404 })
  const { error } = await supabase.rpc('delete_discussion_reply', { p_id: reply.id })
  if (error) return databaseError(error)
  return NextResponse.json({ success: true })
}
