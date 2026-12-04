'use client'

import { useState } from 'react'
import ShareModal from './ShareModal'

export default function ShareButton({
  entityTable,
  entityId,
}: {
  entityTable: 'folders' | 'documents' | 'calendars' | 'tags'
  entityId: string
}) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="px-3 py-1.5 rounded text-sm font-medium text-blue-700
                   hover:text-blue-900 hover:underline underline-offset-4
                   focus-visible:outline-2 focus-visible:outline-offset-2
                   focus-visible:outline-blue-600 transition-colors"
      >
        Share
      </button>

      {open && (
        <ShareModal
          entityTable={entityTable}
          entityId={entityId}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}