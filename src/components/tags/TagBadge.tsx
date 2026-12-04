type Tag = {
  tag_id?:  string
  id?:      string
  code:     string
  label:    string
  category: string
  color:    string | null
  scope?:   string | null
}

export const SCOPE_META: Record<string, { icon: string; label: string; hint: string }> = {
  global:   { icon: '',   label: 'Global',   hint: 'Shared with everyone' },
  personal: { icon: '👤', label: 'Personal', hint: 'Yours — others can see it, only you apply it' },
  private:  { icon: '🔒', label: 'Private',  hint: 'Only you can see it' },
  local:    { icon: '📌', label: 'Local',    hint: 'Belongs to a folder or group' },
}

const CATEGORY_COLORS: Record<string, string> = {
  topic:    'bg-blue-50   text-blue-700   border-blue-200',
  skill:    'bg-green-50  text-green-700  border-green-200',
  type:     'bg-purple-50 text-purple-700 border-purple-200',
  status:   'bg-amber-50  text-amber-700  border-amber-200',
  quality:  'bg-red-50    text-red-700    border-red-200',
  audience: 'bg-cyan-50   text-cyan-700   border-cyan-200',
  location: 'bg-lime-50   text-lime-700   border-lime-200',
  time:     'bg-orange-50 text-orange-700 border-orange-200',
  language: 'bg-pink-50   text-pink-700   border-pink-200',
  custom:   'bg-gray-50   text-gray-700   border-gray-200',
}

export default function TagBadge({
  tag,
  onRemove,
  size = 'sm',
}: {
  tag:      Tag
  onRemove?: () => void
  size?:    'xs' | 'sm' | 'md'
}) {
  const colorCls = CATEGORY_COLORS[tag.category] ?? CATEGORY_COLORS.custom
  const sizeCls  = size === 'xs'
    ? 'text-xs px-1.5 py-0.5'
    : size === 'md'
      ? 'text-sm px-3 py-1'
      : 'text-xs px-2 py-1'

  const scope = tag.scope ? SCOPE_META[tag.scope] : undefined

  return (
    <span
      title={scope?.hint}
      className={`
      inline-flex items-center gap-1 rounded-full border
      font-medium transition-colors
      ${colorCls} ${sizeCls}
    `}>
      {scope?.icon && <span aria-label={scope.label}>{scope.icon}</span>}
      {tag.label}
      {onRemove && (
        <button
          onClick={onRemove}
          className="ml-0.5 hover:opacity-70 transition-opacity
                     leading-none"
          type="button"
        >
          ×
        </button>
      )}
    </span>
  )
}