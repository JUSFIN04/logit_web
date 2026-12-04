import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { databaseError, readInput } from '@/lib/api-input'

export async function GET() {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const [list, unread] = await Promise.all([
    supabase.from('notifications').select('id, kind, title, body, link_url, is_read, created_at')
      .eq('profile_id', user.id).order('created_at', { ascending: false }).order('id').limit(30),
    supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('profile_id', user.id).eq('is_read', false),
  ])
  if (list.error) return databaseError(list.error)
  if (unread.error) return databaseError(unread.error)
  return NextResponse.json(list.data ?? [], { headers: { 'X-Unread-Count': String(unread.count ?? 0) } })
}

export async function PATCH(request: Request) {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  if (request.headers.get('content-type')?.includes('application/json')) {
    const input = await readInput(request, z.object({ id: z.string().uuid().optional() }))
    if (input.response) return input.response
    if (input.data.id) {
      const { data, error } = await supabase.from('notifications')
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq('profile_id', user.id).eq('id', input.data.id).select('id').maybeSingle()
      if (error) return databaseError(error)
      if (!data) return NextResponse.json({ error: 'Notification not found' }, { status: 404 })
      return NextResponse.json({ success: true })
    }
  }
  const { error } = await supabase.rpc('mark_all_notifications_read')
  if (error) return databaseError(error)

  return NextResponse.json({ success: true })
}