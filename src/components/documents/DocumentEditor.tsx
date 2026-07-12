'use client'

import { useState } from 'react'

type DocumentItem = {
  id: string
  type: string
  content: Record<string, unknown> | null
  order_key: string | null
  created_at: string
}

type Document = {
  id: string
  title: string
  visibility: string
  description: string | null
}

export default function DocumentEditor({
  document,
  initialItems,
}: {
  document: Document
  initialItems: DocumentItem[]
}) {
  const [items, setItems] = useState<DocumentItem[]>(initialItems)
  const [newText, setNewText] = useState('')
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function addTextItem(e: React.FormEvent) {
    e.preventDefault()
    if (!newText.trim()) return

    setAdding(true)
    setError(null)

    const res = await fetch(`/api/documents/${document.id}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'text',
        content: { text: newText.trim() },
      }),
    })

    const data = await res.json()

    if (!res.ok) {
      setError(data.error || 'Failed to add item')
      setAdding(false)
      return
    }

    setItems(prev => [...prev, data])
    setNewText('')
    setAdding(false)
  }

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-gray-900 mb-2">
          {document.title}
        </h1>
        {document.description && (
          <p className="text-gray-500">{document.description}</p>
        )}
      </div>

      <div className="space-y-3 mb-8">
        {items.length === 0 ? (
          <p className="text-gray-400 text-sm italic">
            No content yet. Add something below.
          </p>
        ) : (
          items.map(item => (
            <div
              key={item.id}
              className="bg-white border rounded-lg p-4"
            >
              {item.type === 'text' && (
                <p className="text-gray-800 whitespace-pre-wrap">
                  {(item.content as { text: string })?.text}
                </p>
              )}
              {item.type !== 'text' && (
                <p className="text-gray-400 text-sm">
                  [{item.type} item]
                </p>
              )}
            </div>
          ))
        )}
      </div>

      <form
        onSubmit={addTextItem}
        className="bg-white border rounded-lg p-4"
      >
        <p className="text-xs text-gray-400 mb-2 font-medium uppercase
                      tracking-wide">
          Add text
        </p>
        {error && (
          <p className="text-red-600 text-sm mb-2">{error}</p>
        )}
        <textarea
          value={newText}
          onChange={e => setNewText(e.target.value)}
          placeholder="Write something..."
          rows={3}
          className="w-full border border-gray-200 rounded px-3 py-2
                     text-sm focus:outline-none focus:ring-2
                     focus:ring-blue-500 resize-none mb-2"
        />
        <button
          type="submit"
          disabled={adding || !newText.trim()}
          className="bg-blue-600 text-white px-4 py-2 rounded text-sm
                     font-medium hover:bg-blue-700 disabled:opacity-50
                     transition-colors"
        >
          {adding ? 'Adding...' : 'Add'}
        </button>
      </form>
    </div>
  )
}