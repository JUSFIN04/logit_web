import { createClient } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import DocumentEditor from '@/components/documents/DocumentEditor'
import ShareButton from '@/components/documents/ShareButton'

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
      <nav className="bg-white border-b px-6 py-4
                      flex items-center gap-4">
        <Link
          href="/dashboard"
          className="text-gray-400 hover:text-gray-600
                     text-sm transition-colors"
        >
          ← Dashboard
        </Link>
        <span className="text-gray-300">/</span>
        <h1 className="text-sm font-medium text-gray-900 truncate flex-1">
          {document.title}
        </h1>
        <span className="text-xs text-gray-400 border border-gray-200
                         rounded px-2 py-1">
          {document.visibility}
        </span>
        {isOwner && (
          <ShareButton
            entityTable="documents"
            entityId={document.id}
          />
        )}
      </nav>

      <main className="max-w-3xl mx-auto p-6">
        <DocumentEditor
          document={document}
          initialItems={items ?? []}
        />
      </main>
    </div>
  )
}