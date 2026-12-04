type Content = Record<string, unknown> | null
type TimelineEvent = { date: string; title: string; description: string }

const fieldClass = 'w-full rounded border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500'

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function timelineEvents(content: Content): TimelineEvent[] {
  if (!Array.isArray(content?.events)) return []
  return content.events.map((event: unknown) => {
    const value = event && typeof event === 'object' && !Array.isArray(event)
      ? event as Record<string, unknown> : {}
    return { date: text(value.date), title: text(value.title), description: text(value.description) }
  })
}

function signerNames(content: Content): string[] {
  return Array.isArray(content?.signers) ? content.signers.map(text) : []
}

export function TimelineView({ content }: { content: Content }) {
  const events = timelineEvents(content)
  return (
    <section aria-label="Timeline" className="space-y-3">
      {text(content?.title) && <h3 className="font-semibold text-gray-900">{text(content?.title)}</h3>}
      {events.length === 0 ? <p className="text-sm text-gray-500">No timeline events yet.</p> : (
        <ol className="space-y-4 border-l-2 border-blue-200 pl-4">
          {events.map((event, index) => (
            <li key={index}>
              {event.date && <time dateTime={event.date} className="text-xs text-gray-600">{event.date}</time>}
              <p className="font-medium text-gray-900">{event.title || 'Untitled event'}</p>
              {event.description && <p className="whitespace-pre-wrap text-sm text-gray-700">{event.description}</p>}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

export function ContractView({ content }: { content: Content }) {
  const signers = signerNames(content)
  return (
    <section aria-label="Contract draft" className="space-y-3 rounded-xl border p-4">
      <h3 className="font-semibold text-gray-900">{text(content?.title) || 'Contract draft'}</h3>
      {text(content?.parties) && <p className="whitespace-pre-wrap text-sm text-gray-700"><strong>Parties:</strong> {text(content?.parties)}</p>}
      {text(content?.terms) && <div><h4 className="text-sm font-semibold">Terms</h4>
        <p className="whitespace-pre-wrap text-sm text-gray-700">{text(content?.terms)}</p></div>}
      {signers.some(name => name.trim()) && <div><h4 className="text-sm font-semibold">Names</h4>
        <ul className="list-inside list-disc text-sm text-gray-700">{signers.filter(name => name.trim()).map((name, index) => <li key={index}>{name}</li>)}</ul></div>}
      <p className="text-xs text-gray-600">Draft only. Names are editable and are not signatures or identity verification.</p>
    </section>
  )
}

export function TimelineForm({ content, onChange }: { content: Record<string, unknown>; onChange: (content: Record<string, unknown>) => void }) {
  const events = timelineEvents(content)
  const updateEvent = (index: number, patch: Partial<TimelineEvent>) =>
    onChange({ ...content, events: events.map((event, i) => i === index ? { ...event, ...patch } : event) })
  return (
    <div className="space-y-3">
      <label className="block text-sm">Timeline title
        <input className={fieldClass} value={text(content.title)} onChange={e => onChange({ ...content, title: e.target.value })} />
      </label>
      {events.map((event, index) => (
        <fieldset key={index} className="space-y-2 rounded border p-3">
          <legend className="px-1 text-sm font-medium">Event {index + 1}</legend>
          <label className="block text-sm">Date
            <input type="date" className={fieldClass} value={event.date} onChange={e => updateEvent(index, { date: e.target.value })} />
          </label>
          <label className="block text-sm">Title
            <input className={fieldClass} value={event.title} onChange={e => updateEvent(index, { title: e.target.value })} />
          </label>
          <label className="block text-sm">Description
            <textarea className={fieldClass} rows={2} value={event.description} onChange={e => updateEvent(index, { description: e.target.value })} />
          </label>
          <button type="button" className="text-sm text-red-700 hover:underline"
            onClick={() => onChange({ ...content, events: events.filter((_, i) => i !== index) })}>Remove event</button>
        </fieldset>
      ))}
      <button type="button" className="text-sm text-blue-700 hover:underline"
        onClick={() => onChange({ ...content, events: [...events, { date: '', title: '', description: '' }] })}>+ Add event</button>
    </div>
  )
}

export function ContractForm({ content, onChange }: { content: Record<string, unknown>; onChange: (content: Record<string, unknown>) => void }) {
  const signers = signerNames(content)
  return (
    <div className="space-y-3">
      <label className="block text-sm">Contract title
        <input className={fieldClass} value={text(content.title)} onChange={e => onChange({ ...content, title: e.target.value })} />
      </label>
      <label className="block text-sm">Parties
        <textarea className={fieldClass} rows={2} value={text(content.parties)} onChange={e => onChange({ ...content, parties: e.target.value })} />
      </label>
      <label className="block text-sm">Terms
        <textarea className={fieldClass} rows={6} value={text(content.terms)} onChange={e => onChange({ ...content, terms: e.target.value })} />
      </label>
      <p className="text-sm font-medium">Names (not signatures)</p>
      {signers.map((name, index) => (
        <div key={index} className="flex items-center gap-2">
          <label className="flex-1 text-sm">Name {index + 1}
            <input className={fieldClass} value={name} onChange={e => onChange({ ...content, signers: signers.map((value, i) => i === index ? e.target.value : value) })} />
          </label>
          <button type="button" className="text-sm text-red-700 hover:underline" onClick={() => onChange({ ...content, signers: signers.filter((_, i) => i !== index) })}>Remove name {index + 1}</button>
        </div>
      ))}
      <button type="button" className="text-sm text-blue-700 hover:underline" onClick={() => onChange({ ...content, signers: [...signers, ''] })}>+ Add name</button>
      <p className="text-xs text-gray-600">Names are editable and do not verify identity or record a signature.</p>
    </div>
  )
}
