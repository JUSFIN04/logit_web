import type { Metadata } from 'next'
import AppNavbar from '@/components/navigation/AppNavbar'
import DocumentPanel from '@/components/documents/DocumentPanel'
import PublicEntityView from '@/components/public/PublicEntityView'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { robots: { index: false, follow: false } }

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return <PublicEntityView table="documents" id={id} />

  return (
    <div className="min-h-screen bg-gray-50">
      <AppNavbar />
      <main className="max-w-3xl mx-auto p-6">
        <DocumentPanel id={id} userId={user.id} />
      </main>
    </div>
  )
}
