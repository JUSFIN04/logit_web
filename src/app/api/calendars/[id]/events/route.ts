import { createClient, createClientWithAccessToken } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { z } from 'zod'

const CreateEventSchema = z.object({
  title:       z.string().min(1).max(200).trim(),
  description: z.string().max(2000).optional(),
  location:    z.string().max(200).optional(),
  starts_at:   z.string().datetime(),
  ends_at:     z.string().datetime().optional(),
  is_all_day:  z.boolean().default(false),
  status:      z.enum(['confirmed','tentative','cancelled'])
                .default('confirmed'),
})

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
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

  const body   = await request.json()
  const parsed = CreateEventSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid input', details: parsed.error.flatten() },
      { status: 400 }
    )
  }

  const { error } = await db
    .from('calendar_events')
    .insert({
      calendar_id: id,
      owner_id:    user.id,
      title:       parsed.data.title,
      description: parsed.data.description,
      location:    parsed.data.location,
      starts_at:   parsed.data.starts_at,
      ends_at:     parsed.data.ends_at,
      is_all_day:  parsed.data.is_all_day,
      status:      parsed.data.status,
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

  return NextResponse.json({ ok: true }, { status: 201 })
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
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

  const { searchParams } = new URL(request.url)
  const from = searchParams.get('from')
  const to   = searchParams.get('to')

  let query = db
    .from('calendar_events')
    .select('*')
    .eq('calendar_id', id)
    .is('deleted_at', null)
    .order('starts_at', { ascending: true })

  if (from) query = query.gte('starts_at', from)
  if (to)   query = query.lte('starts_at', to)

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