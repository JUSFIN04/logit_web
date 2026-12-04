import Link from 'next/link'
import { contextFeedHref, type FeedContext } from '@/lib/discussions'

export default function FeedSidebar({ contexts, activeId, related = [] }: { contexts: FeedContext[]; activeId?: string; related?: FeedContext[] }) {
  return (
    <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start" aria-label="Feed context">
      <section className="bg-white border rounded-xl p-4">
        <h2 className="font-semibold mb-2">Your spaces</h2>
        <div className="flex flex-col gap-2 text-sm text-blue-700">
          <Link href="/messages">Private messages (separate inbox)</Link>
          <Link href="/groups">Groups</Link>
          <Link href="/shared-with-me">Shared with me</Link>
          <Link href="/notifications">Notification dashboard</Link>
          <Link href="/forms">Guest forms and responses</Link>
        </div>
      </section>
      {activeId && <section className="bg-blue-50 border rounded-xl p-4">
        <h2 className="font-semibold mb-2">Related to this context</h2>
        <ul className="space-y-2 text-sm max-h-64 overflow-auto">
          {related.map(item => <li key={item.id}><Link href={item.href} className="block text-blue-700">{item.label}</Link><Link href={contextFeedHref(item.table, item.id)} className="text-xs text-gray-500">{item.table} feed</Link></li>)}
        </ul>
        {related.length === 0 && <p className="text-xs text-gray-500">No accessible linked resources.</p>}
      </section>}
      {(['groups', 'tags', 'folders', 'documents', 'calendars'] as const).map(table => (
        <section key={table} className="bg-white border rounded-xl p-4">
          <h2 className="font-semibold capitalize mb-2">{table}</h2>
          <ul className="space-y-2 max-h-48 overflow-auto text-sm">
            {contexts.filter(context => context.table === table).map(context => (
              <li key={context.id} className={activeId === context.id ? 'bg-blue-50 rounded px-2 py-1' : ''}>
                <Link href={contextFeedHref(table, context.id)} className="block text-blue-700 truncate">{context.label}</Link>
                <Link href={context.href} className="text-xs text-gray-500 hover:underline">Open resource</Link>
              </li>
            ))}
          </ul>
          {!contexts.some(context => context.table === table) && <p className="text-xs text-gray-500">No accessible resources.</p>}
        </section>
      ))}
      <p className="text-xs text-gray-500">Lists show up to 40 accessible resources per type. A context never grants access to linked resources or DMs.</p>
    </aside>
  )
}
