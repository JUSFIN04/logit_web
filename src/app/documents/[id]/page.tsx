import { createClient } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import DocumentEditor from '@/components/documents/DocumentEditor'
import ShareButton from '@/components/documents/ShareButton'
import EntityStandingPanel from '@/components/standing/EntityStandingPanel'
import EngagementBar from '@/components/engagement/EngagementBar'
import AppNavbar from '@/components/navigation/AppNavbar'

export default async function DocumentPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  const { data: document } = await supabase
    .from('documents')
    .select('*')
    .eq('id', id)
    .is('deleted_at', null)
    .single()

  if (!document) notFound()

  const { data: items } = await supabase
    .from('document_items')
    .select('*')
    .eq('document_id', id)
    .is('deleted_at', null)
    .order('order_key', { ascending: true, nullsFirst: false })

  const isOwner = document.owner_id === user.id

  return (
    <div className="min-h-screen bg-gray-50">
      <AppNavbar />

      <main className="max-w-3xl mx-auto p-6">
        <div className="flex items-center gap-4 mb-4">
          <h1 className="text-sm font-medium text-gray-900 truncate flex-1">
            {document.title}
          </h1>
          <span className="text-xs text-gray-400 border border-gray-200 rounded px-2 py-1">
            {document.visibility}
          </span>
          {isOwner && (
            <ShareButton
              entityTable="documents"
              entityId={document.id}
            />
          )}
          <EntityStandingPanel
            entityId={document.id}
            entityKind="document"
          />
        </div>
        <div className="mb-4">
          <EngagementBar
            entityId={document.id}
            entityKind="document"
          />
        </div>
        <DocumentEditor
          document={document}
          initialItems={items ?? []}
        />
      </main>
    </div>
  )
}