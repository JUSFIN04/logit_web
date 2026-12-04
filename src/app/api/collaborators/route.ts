import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'

export async function GET(request: Request) {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { searchParams } = new URL(request.url)
  const table = searchParams.get('table')
  const id = searchParams.get('id')

  if (!table || !id) {
    return NextResponse.json(
      { error: 'Missing table or id' },
      { status: 400 }
    )
  }

  const { data, error } = await supabase
    .rpc('get_entity_shares', {
      p_table: table,
      p_id: id,
    })

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  const { data: links, error: linksError } = await supabase
    .rpc('get_share_links', {
      p_table: table,
      p_id: id,
    })

  if (linksError) {
    return NextResponse.json({ error: linksError.message }, { status: 500 })
  }

  return NextResponse.json({ shares: data ?? [], links: links ?? [] })
}