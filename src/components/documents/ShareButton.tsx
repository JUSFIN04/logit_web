'use client'

import { useState } from 'react'
import ShareModal from './ShareModal'

export default function ShareButton({
  entityTable,
  entityId,
}: {
  entityTable: 'folders' | 'documents'
  entityId: string
}) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="bg-gray-900 text-white px-3 py-1.5 rounded text-sm
                   font-medium hover:bg-gray-700 transition-colors"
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