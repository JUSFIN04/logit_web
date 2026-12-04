import type { Metadata } from 'next'
import PublicEntityView from '@/components/public/PublicEntityView'
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { z } from 'zod'

export const metadata: Metadata = { robots: { index: false, follow: false } }

export default async function FolderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (z.string().uuid().safeParse(id).success) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (user) redirect(`/dashboard?tab=posts&folder=${id}`)
  }
  return <PublicEntityView table="folders" id={id} />
}
