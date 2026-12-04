import { createClient } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import AppNavbar from '@/components/navigation/AppNavbar'
import TagPicker from '@/components/tags/TagPicker'
import Link from 'next/link'
import { contextFeedHref } from '@/lib/discussions'

type GroupOwner = {
  id: string
  username: string
  display_name: string | null
}

type GroupMember = {
  profile_id: string
  role: string
  joined_at: string
  profiles: {
    id: string
    username: string
    display_name: string | null
  } | {
    id: string
    username: string
    display_name: string | null
  }[] | null
}

export default async function GroupPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  const { data: group } = await supabase
    .from('groups')
    .select(`
      id, name, slug, description, visibility,
      join_policy, created_at, owner_id,
      profiles:owner_id (
        id, username, display_name
      )
    `)
    .eq('slug', slug)
    .is('deleted_at', null)
    .single()

  if (!group) notFound()

  const owner = Array.isArray(group.profiles)
    ? group.profiles[0]
    : group.profiles

  const { count: memberCount } = await supabase
    .from('group_members')
    .select('*', { count: 'exact', head: true })
    .eq('group_id', group.id)

  const { data: members } = await supabase
    .from('group_members')
    .select(`
      profile_id, role, joined_at,
      profiles:profile_id (
        id, username, display_name
      )
    `)
    .eq('group_id', group.id)
    .order('joined_at', { ascending: true })
    .limit(25)

  const normalizedMembers: GroupMember[] = (members ?? []) as GroupMember[]

  const [{ data: groupTags }, { data: membership }] = await Promise.all([
    supabase.rpc('get_entity_tags', { p_entity_id: group.id }),
    supabase
      .from('group_members')
      .select('role')
      .eq('group_id', group.id)
      .eq('profile_id', user.id)
      .maybeSingle(),
  ])
  const isMember = !!membership || group.owner_id === user.id

  return (
    <div className="min-h-screen bg-gray-50">
      <AppNavbar />

      <main className="max-w-4xl mx-auto p-6 space-y-6">
        <section className="bg-white border rounded-xl p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-wide text-gray-400 mb-1">
                Group
              </p>
              <h1 className="text-2xl font-semibold text-gray-900">
                {group.name}
              </h1>
              <p className="text-sm text-gray-500 mt-1">@{group.slug}</p>
            </div>
            <div className="text-right text-xs text-gray-500 space-y-1">
              <p>{group.visibility}</p>
              <p>{group.join_policy}</p>
            </div>
          </div>

          {group.description && (
            <p className="text-sm text-gray-700 mt-4 whitespace-pre-wrap">
              {group.description}
            </p>
          )}

          <div className="mt-4 pt-4 border-t text-xs text-gray-500 grid grid-cols-1 sm:grid-cols-3 gap-2">
            <p>
              Owner: {owner?.display_name || owner?.username || 'unknown'}
            </p>
            <p>
              Members: {memberCount ?? 0}
            </p>
            <p>
              Created: {new Date(group.created_at).toLocaleDateString()}
            </p>
          </div>

          {(isMember || (groupTags?.length ?? 0) > 0) && (
            <div className="mt-4 pt-4 border-t">
              <TagPicker
                entityId={group.id}
                entityKind="group"
                initialTags={groupTags ?? []}
                editable={isMember}
                localContexts={[{ id: group.id, kind: 'group', label: `👥 ${group.name}` }]}
              />
            </div>
          )}
          <Link href={contextFeedHref('groups', group.id)} className="inline-block mt-4 text-blue-700 text-sm">Open group posts and discussions</Link>
        </section>

        <section className="bg-white border rounded-xl p-6">
          <h2 className="text-sm font-semibold text-gray-900 mb-3">Members</h2>

          {normalizedMembers.length === 0 ? (
            <p className="text-sm text-gray-500">
              Member details are not available for your current access level.
            </p>
          ) : (
            <div className="space-y-2">
              {normalizedMembers.map((member) => {
                const profile = Array.isArray(member.profiles)
                  ? member.profiles[0]
                  : member.profiles

                return (
                  <div
                    key={`${member.profile_id}-${member.joined_at}`}
                    className="border rounded-lg px-3 py-2 flex items-center justify-between"
                  >
                    <div>
                      <p className="text-sm text-gray-900">
                        {profile?.display_name || profile?.username || member.profile_id}
                      </p>
                      <p className="text-xs text-gray-500">@{profile?.username || 'unknown'}</p>
                    </div>
                    <p className="text-xs text-gray-500">{member.role}</p>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  )
}
