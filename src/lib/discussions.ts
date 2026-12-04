import { z } from 'zod'

export const ContextTable = z.enum(['documents', 'folders', 'groups', 'tags', 'calendars'])
export type ContextTable = z.infer<typeof ContextTable>
export const FeedMode = z.enum(['home', 'following', 'groups', 'tags', 'folders', 'entities', 'documents'])

export const CreateDiscussion = z.object({
  kind: z.enum(['thread', 'blog']),
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(30000),
  visibility: z.enum(['public', 'private']).default('public'),
  context_table: ContextTable.nullable().default(null),
  context_id: z.string().uuid().nullable().default(null),
  document_id: z.string().uuid().nullable().default(null),
}).refine(value => Boolean(value.context_table) === Boolean(value.context_id), {
  message: 'Select both a context type and a resource',
})

export const DiscussionCard = z.object({
  id: z.string().uuid(),
  kind: z.enum(['thread', 'blog']),
  title: z.string(),
  body: z.string(),
  author_id: z.string().uuid(),
  author: z.string().nullable(),
  created_at: z.string(),
  is_locked: z.boolean(),
  context_table: ContextTable.nullable(),
  context_id: z.string().uuid().nullable(),
  reply_count: z.number(),
})
export type DiscussionCard = z.infer<typeof DiscussionCard>

export type FeedContext = { id: string; table: ContextTable; label: string; href: string }

export const GuestField = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  label: z.string().trim().min(1).max(200),
  type: z.enum(['text', 'textarea']),
  required: z.boolean(),
})
export type GuestField = z.infer<typeof GuestField>
export const GuestFields = z.array(GuestField).min(1).max(20).refine(
  fields => new Set(fields.map(field => field.key)).size === fields.length,
  { message: 'Field keys must be unique' },
)
export const GuestCode = z.string().regex(/^[!-~]{8,64}$/, 'Use 8-64 printable ASCII characters without spaces')
export const BearerToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
export const GuestFormView = z.object({
  title: z.string(),
  description: z.string(),
  fields: GuestFields,
  is_open: z.boolean(),
})
export const GuestReceipt = z.object({
  title: z.string(),
  display_name: z.string(),
  status: z.enum(['received', 'reviewed']),
  verification_method: z.enum(['invitation_code', 'shared_code']),
  host_response: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
})

export function contextFeedHref(table: ContextTable, id: string) {
  return `/feed?mode=entities&context_table=${table}&context_id=${encodeURIComponent(id)}`
}

export function verificationLabel(method: string) {
  return method === 'invitation_code'
    ? 'Individual invitation code accepted; contact and identity not verified'
    : 'Shared access code accepted; contact and identity not verified'
}
