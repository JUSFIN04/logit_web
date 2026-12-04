import { createClient } from '@/lib/supabase/server'
import { type ContextTable, type FeedContext } from '@/lib/discussions'
import { z } from 'zod'

export async function getFeedContexts() {
  const db = await createClient()
  const [documents, folders, groups, tags, calendars] = await Promise.all([
    db.from('documents').select('id, title').is('deleted_at', null).order('updated_at', { ascending: false }).limit(40),
    db.from('folders').select('id, name').is('deleted_at', null).order('name').limit(40),
    db.from('groups').select('id, name, slug').is('deleted_at', null).order('name').limit(40),
    db.from('tags').select('id, label').eq('is_active', true).order('label').limit(40),
    db.from('calendars').select('id, name').is('deleted_at', null).order('name').limit(40),
  ])
  for (const result of [documents, folders, groups, tags, calendars]) {
    if (result.error) throw new Error(`Unable to load feed contexts: ${result.error.message}`)
  }
  return [
    ...(documents.data ?? []).map(row => ({ id: row.id, table: 'documents' as const, label: row.title, href: `/documents/${row.id}` })),
    ...(folders.data ?? []).map(row => ({ id: row.id, table: 'folders' as const, label: row.name, href: `/dashboard?tab=posts&folder=${row.id}` })),
    ...(groups.data ?? []).map(row => ({ id: row.id, table: 'groups' as const, label: row.name, href: `/groups/${row.slug}` })),
    ...(tags.data ?? []).map(row => ({ id: row.id, table: 'tags' as const, label: row.label, href: `/tags/${row.id}` })),
    ...(calendars.data ?? []).map(row => ({ id: row.id, table: 'calendars' as const, label: row.name, href: `/calendar/${row.id}` })),
  ] satisfies FeedContext[]
}

export async function getFeedContext(table: ContextTable, id: string): Promise<FeedContext | null> {
  const db = await createClient()
  if (table === 'documents') {
    const { data, error } = await db.from(table).select('id, title').eq('id', id).is('deleted_at', null).maybeSingle()
    if (error) throw new Error(error.message)
    return data ? { id, table, label: data.title, href: `/documents/${id}` } : null
  }
  if (table === 'tags') {
    const { data, error } = await db.from(table).select('id, label').eq('id', id).eq('is_active', true).maybeSingle()
    if (error) throw new Error(error.message)
    return data ? { id, table, label: data.label, href: `/tags/${id}` } : null
  }
  if (table === 'groups') {
    const { data, error } = await db.from(table).select('id, name, slug').eq('id', id).is('deleted_at', null).maybeSingle()
    if (error) throw new Error(error.message)
    return data ? { id, table, label: data.name, href: `/groups/${data.slug}` } : null
  }
  const { data, error } = await db.from(table).select('id, name').eq('id', id).is('deleted_at', null).maybeSingle()
  if (error) throw new Error(error.message)
  return data ? { id, table, label: data.name, href: table === 'folders' ? `/dashboard?tab=posts&folder=${id}` : `/calendar/${id}` } : null
}

export async function getRelatedFeedContexts(context: FeedContext): Promise<FeedContext[]> {
  const db = await createClient()
  const { data: tagData, error: tagError } = await db.rpc('get_entity_tags', { p_entity_id: context.id })
  if (tagError) throw new Error(`Unable to load context tags: ${tagError.message}`)
  const tags = z.array(z.object({ tag_id: z.string().uuid(), label: z.string() })).parse(tagData)
  const related: FeedContext[] = tags.map(tag => ({ id: tag.tag_id, table: 'tags', label: tag.label, href: `/tags/${tag.tag_id}` }))
  if (context.table === 'documents') {
    const { data, error } = await db.from('documents').select('folder_id').eq('id', context.id).maybeSingle()
    if (error) throw new Error(error.message)
    const folder = data?.folder_id ? await getFeedContext('folders', data.folder_id) : null
    if (folder) related.push(folder)
  } else if (context.table === 'folders') {
    const [documents, folders] = await Promise.all([
      db.from('documents').select('id, title').eq('folder_id', context.id).is('deleted_at', null).order('updated_at', { ascending: false }).limit(20),
      db.from('folders').select('id, name').eq('parent_id', context.id).is('deleted_at', null).order('name').limit(20),
    ])
    if (documents.error) throw new Error(documents.error.message)
    if (folders.error) throw new Error(folders.error.message)
    related.push(...(documents.data ?? []).map(row => ({ id: row.id, table: 'documents' as const, label: row.title, href: `/documents/${row.id}` })))
    related.push(...(folders.data ?? []).map(row => ({ id: row.id, table: 'folders' as const, label: row.name, href: `/dashboard?tab=posts&folder=${row.id}` })))
  } else if (context.table === 'tags') {
    const { data, error } = await db.from('entity_tags').select('entity_id, entity_kind').eq('tag_id', context.id).limit(30)
    if (error) throw new Error(error.message)
    const tables = new Map<string, ContextTable>([
      ['document', 'documents'], ['folder', 'folders'], ['group', 'groups'], ['tag', 'tags'], ['calendar', 'calendars'],
    ])
    const resources = await Promise.all((data ?? []).map(row => {
      const table = tables.get(row.entity_kind)
      return table ? getFeedContext(table, row.entity_id) : Promise.resolve(null)
    }))
    related.push(...resources.filter((resource): resource is FeedContext => resource !== null))
  }
  return [...new Map(related.filter(item => item.id !== context.id).map(item => [item.id, item])).values()]
}
