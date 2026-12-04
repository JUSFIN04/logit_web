import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { CreateDiscussion } from '@/lib/discussions'
import { databaseError, readInput } from '@/lib/api-input'

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const input = await readInput(request, CreateDiscussion)
  if (input.response) return input.response
  const value = input.data
  const { data, error } = await supabase.rpc('create_discussion', {
    p_kind: value.kind, p_title: value.title, p_body: value.body, p_visibility: value.visibility,
    p_context_table: value.context_table, p_context_id: value.context_id, p_document_id: value.document_id,
  })
  if (error) return databaseError(error)
  return NextResponse.json({ id: data }, { status: 201 })
}

export async function PATCH(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const input = await readInput(request, z.discriminatedUnion('action', [
    z.object({ id: z.string().uuid(), action: z.literal('edit'), title: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(30000) }),
    z.object({ id: z.string().uuid(), action: z.enum(['lock', 'unlock', 'delete']) }),
  ]))
  if (input.response) return input.response
  const value = input.data
  const { error } = await supabase.rpc('update_discussion', {
    p_id: value.id, p_action: value.action,
    p_title: value.action === 'edit' ? value.title : null,
    p_body: value.action === 'edit' ? value.body : null,
  })
  if (error) return databaseError(error)
  return NextResponse.json({ success: true })
}
