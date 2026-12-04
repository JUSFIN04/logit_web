import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import TemplateGallery from '@/components/templates/TemplateGallery'

export default async function TemplatesPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  const { data: templates } = await supabase
    .from('templates')
    .select(`
      *,
      profiles:owner_id (username, display_name)
    `)
    .or('is_platform.eq.true,owner_id.eq.' + user.id)
    .order('is_platform', { ascending: false })
    .order('fork_count',  { ascending: false })

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white border-b px-6 py-4 flex items-center gap-4">
        <Link href="/feed"
              className="text-gray-400 hover:text-gray-600 text-sm transition-colors">
          ← Feed
        </Link>
        <h1 className="text-lg font-semibold text-gray-900">Templates</h1>
      </nav>
      <main className="max-w-4xl mx-auto p-6">
        <TemplateGallery
          templates={templates ?? []}
          currentUserId={user.id}
        />
      </main>
    </div>
  )
}