import { z } from 'zod'
import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import GuestPostsView from '@/components/public/GuestPostsView'

const item = z.object({ type: z.string(), content: z.record(z.string(), z.unknown()).nullable() })
const contentSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('document'), id: z.string().uuid(), title: z.string(), description: z.string().nullable(), items: z.array(item) }),
  z.object({ type: z.literal('folder'), id: z.string().uuid(), title: z.string(), folders: z.array(z.object({ id: z.string().uuid(), name: z.string() })), documents: z.array(z.object({ id: z.string().uuid(), title: z.string(), description: z.string().nullable() })) }),
  z.object({ type: z.literal('calendar'), id: z.string().uuid(), title: z.string(), description: z.string().nullable(), events: z.array(z.object({ title: z.string(), description: z.string().nullable(), location: z.string().nullable(), starts_at: z.string(), ends_at: z.string().nullable(), is_all_day: z.boolean() })) }),
  z.object({ type: z.literal('tag'), id: z.string().uuid(), title: z.string(), description: z.string().nullable(), category: z.string(), color: z.string().nullable() }),
])

export default async function PublicEntityView({ table, id }: {
  table: 'documents' | 'folders' | 'calendars' | 'tags'
  id: string
}) {
  if (!z.string().uuid().safeParse(id).success) notFound()
  const db = await createClient()
  const { data, error } = await db.rpc('get_public_entity', { p_table: table, p_id: id })
  if (error) throw new Error(`Unable to load public item: ${error.message}`)
  if (!data) notFound()
  const content = contentSchema.parse(data)

  return <GuestPostsView content={content} shared={false} />
}
