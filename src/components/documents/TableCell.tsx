export type CellType = 'text' | 'image' | 'video' | 'audio' | 'link' | 'file'

export type TableCellValue =
  | string
  | { type: CellType; text?: string; url?: string; label?: string }

export const CELL_TYPES: { type: CellType; label: string }[] = [
  { type: 'text',  label: 'Text' },
  { type: 'image', label: 'Image' },
  { type: 'video', label: 'Video' },
  { type: 'audio', label: 'Audio' },
  { type: 'link',  label: 'Link' },
  { type: 'file',  label: 'File' },
]

export function normalizeCell(value: unknown): Exclude<TableCellValue, string> {
  if (typeof value === 'string') return { type: 'text', text: value }
  if (value && typeof value === 'object' && 'type' in value) {
    return value as Exclude<TableCellValue, string>
  }
  return { type: 'text', text: '' }
}

export function cellText(value: unknown): string {
  const cell = normalizeCell(value)
  if (cell.type === 'text') return cell.text ?? ''
  return cell.label || cell.url || ''
}

// Only allow http(s) so cell URLs can't inject javascript: or data: payloads.
function safeUrl(raw: string | undefined) {
  const value = raw?.trim()
  if (!value) return null
  const href = /^https?:\/\//i.test(value) ? value : `https://${value}`
  try {
    const parsed = new URL(href)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null
  } catch {
    return null
  }
}

export function TableCellView({ value, compact = false }: { value: unknown; compact?: boolean }) {
  const cell = normalizeCell(value)
  if (cell.type === 'text') return <>{cell.text ?? ''}</>

  const url = safeUrl(cell.url)
  if (!url) return <span className="text-gray-300 italic">—</span>
  const label = cell.label?.trim()

  switch (cell.type) {
    case 'image':
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={label ?? ''}
          className={`${compact ? 'max-h-12' : 'max-h-32'} max-w-48 rounded border object-cover`} />
      )
    case 'video':
      return compact
        ? <a href={url} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">🎬 {label || 'Video'}</a>
        : <video controls preload="metadata" className="max-h-40 max-w-64 rounded border"><source src={url} /></video>
    case 'audio':
      return compact
        ? <a href={url} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">🎵 {label || 'Audio'}</a>
        : <audio controls preload="metadata" className="max-w-64"><source src={url} /></audio>
    case 'file':
      return (
        <a href={url} target="_blank" rel="noopener noreferrer" download
          className="text-blue-600 hover:underline">
          📎 {label || 'Download'}
        </a>
      )
    case 'link':
    default:
      return (
        <a href={url} target="_blank" rel="noopener noreferrer"
          className="text-blue-600 hover:underline break-all">
          🔗 {label || new URL(url).hostname.replace(/^www\./, '')}
        </a>
      )
  }
}
