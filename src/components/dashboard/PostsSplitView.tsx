'use client'

import { useRef, useState, type CSSProperties, type ReactNode } from 'react'

const MIN_WIDTH = 20
const MAX_WIDTH = 70
const DEFAULT_WIDTH = 100 / 3
const DIVIDER_REM = 1

function clamp(value: number) {
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, value))
}

export default function PostsSplitView({ feed, preview, feedId = 'dashboard-post-feed' }: {
  feed: ReactNode
  preview: ReactNode
  feedId?: string
}) {
  const [width, setWidth] = useState(DEFAULT_WIDTH)
  const containerRef = useRef<HTMLDivElement>(null)
  const pointerRef = useRef<number | null>(null)
  const style: CSSProperties & { '--feed-width': string } = {
    '--feed-width': `calc(${width}% - ${width * DIVIDER_REM / 100}rem)`,
  }

  function resize(clientX: number, dividerWidth: number) {
    const container = containerRef.current
    if (!container) return
    const rect = container.getBoundingClientRect()
    const availableWidth = rect.width - dividerWidth
    if (availableWidth <= 0) return
    setWidth(clamp((clientX - rect.left - dividerWidth / 2) / availableWidth * 100))
  }

  return (
    <div
      ref={containerRef}
      style={style}
      className="grid grid-cols-1 gap-y-4 md:gap-0 md:grid-cols-[minmax(0,var(--feed-width))_1rem_minmax(0,1fr)] md:items-start"
    >
      {feed}
      <div
        role="separator"
        aria-label="Resize feed list"
        aria-orientation="vertical"
        aria-controls={feedId}
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        aria-valuenow={Math.round(width)}
        aria-valuetext={`Feed list ${Math.round(width)} percent`}
        tabIndex={0}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return
          pointerRef.current = event.pointerId
          event.currentTarget.setPointerCapture(event.pointerId)
          event.preventDefault()
          resize(event.clientX, event.currentTarget.getBoundingClientRect().width)
        }}
        onPointerMove={event => {
          if (pointerRef.current === event.pointerId) resize(event.clientX, event.currentTarget.getBoundingClientRect().width)
        }}
        onPointerUp={event => {
          if (pointerRef.current === event.pointerId) pointerRef.current = null
        }}
        onPointerCancel={event => {
          if (pointerRef.current === event.pointerId) pointerRef.current = null
        }}
        onLostPointerCapture={() => { pointerRef.current = null }}
        onKeyDown={event => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault()
            setWidth(current => clamp(current + (event.key === 'ArrowLeft' ? -5 : 5)))
          } else if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault()
            setWidth(event.key === 'Home' ? MIN_WIDTH : MAX_WIDTH)
          }
        }}
        className="hidden md:flex sticky top-6 self-stretch min-h-24 justify-center cursor-col-resize touch-none group focus-visible:outline-2 focus-visible:outline-blue-600 rounded"
      >
        <span aria-hidden="true" className="w-1 rounded-full bg-gray-300 group-hover:bg-blue-500 group-focus-visible:bg-blue-600" />
      </div>
      {preview}
    </div>
  )
}
