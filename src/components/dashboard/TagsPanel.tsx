import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import TagStudio, { type StudioTag } from '@/components/tags/TagStudio'
import type { TagContext } from '@/components/tags/TagPicker'

export default async function TagsPanel() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  const [
    { data: folders },
    { data: memberships },
    { data: categories },
    { data: shareableTagIds, error: shareableTagsError },
    { data: editableTagIds, error: editableTagsError },
    { data: sharedRows, error: sharedRowsError },
  ] = await Promise.all([
    supabase
      .from('folders')
      .select('id, name')
      .eq('owner_id', user.id)
      .is('deleted_at', null)
      .order('name'),
    supabase
      .from('group_members')
      .select('groups ( id, name, deleted_at )')
      .eq('profile_id', user.id),
    supabase
      .from('tag_categories')
      .select('code, label, icon')
      .eq('is_active', true)
      .order('code'),
    supabase.rpc('get_manageable_entity_ids', { p_table: 'tags' }),
    supabase.rpc('get_editable_entity_ids', { p_table: 'tags' }),
    supabase.rpc('get_shared_with_me'),
  ])
  if (shareableTagsError) console.error('Unable to load shareable tags:', shareableTagsError)
  if (editableTagsError) console.error('Unable to load editable tags:', editableTagsError)
  if (sharedRowsError) console.error('Unable to load shared tags:', sharedRowsError)

  const groups = (memberships ?? [])
    .map(m => (Array.isArray(m.groups) ? m.groups[0] : m.groups) as
      { id: string; name: string; deleted_at: string | null } | null)
    .filter((g): g is { id: string; name: string; deleted_at: null } => !!g && !g.deleted_at)

  const contexts: TagContext[] = [
    ...(folders ?? []).map(f => ({ id: f.id, kind: 'folder', label: `📁 ${f.name}` })),
    ...groups.map(g => ({ id: g.id, kind: 'group', label: `👥 ${g.name}` })),
  ]

  const tagSelect = `
    id, code, label, description, category, color, icon,
    scope, scope_entity_id, scope_entity_kind,
    created_by, is_platform, is_active, usage_count, created_at,
    tag_synonyms ( id, synonym )
  `

  // own tags in every scope, plus local tags others made in my contexts
  const aclTagIds = ((sharedRows ?? []) as { entity_table: string; entity_id: string }[])
    .filter(row => row.entity_table === 'tags')
    .map(row => row.entity_id)
  const [{ data: mine }, { data: sharedLocal }, { data: sharedAcl }] = await Promise.all([
    supabase
      .from('tags')
      .select(tagSelect)
      .eq('created_by', user.id)
      .order('created_at', { ascending: false }),
    contexts.length
      ? supabase
          .from('tags')
          .select(tagSelect)
          .eq('scope', 'local')
          .neq('created_by', user.id)
          .in('scope_entity_id', contexts.map(c => c.id))
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [] }),
    aclTagIds.length
      ? supabase.from('tags').select(tagSelect).in('id', aclTagIds)
      : Promise.resolve({ data: [] }),
  ])

  const allTags = new Map<string, StudioTag>()
  for (const tag of [...(mine ?? []), ...(sharedLocal ?? []), ...(sharedAcl ?? [])] as StudioTag[]) {
    allTags.set(tag.id, tag)
  }

  return (
        <TagStudio
          userId={user.id}
          initialTags={[...allTags.values()]}
          contexts={contexts}
          categories={categories ?? []}
          shareableTagIds={shareableTagIds ?? []}
          editableTagIds={editableTagIds ?? []}
        />
  )
}
