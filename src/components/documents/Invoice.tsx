export type InvoiceLineItem = {
  description: string
  quantity:    number
  unit_price:  number
}

export type InvoiceStatus = 'draft' | 'sent' | 'paid' | 'overdue' | 'void'

export const INVOICE_STATUSES: InvoiceStatus[] = ['draft', 'sent', 'paid', 'overdue', 'void']

export function defaultInvoiceContent(): Record<string, unknown> {
  const today = new Date().toISOString().slice(0, 10)
  return {
    number:     '',
    status:     'draft',
    issued_at:  today,
    due_at:     '',
    from:       '',
    bill_to:    '',
    currency:   'USD',
    tax_rate:   0,
    line_items: [{ description: '', quantity: 1, unit_price: 0 }],
    notes:      '',
  }
}

function num(value: unknown) {
  const n = typeof value === 'number' ? value : parseFloat(String(value ?? ''))
  return Number.isFinite(n) ? n : 0
}

export function invoiceTotals(content: Record<string, unknown> | null) {
  const lines = Array.isArray(content?.line_items)
    ? (content.line_items as InvoiceLineItem[])
    : []
  const subtotal = lines.reduce((sum, l) => sum + num(l.quantity) * num(l.unit_price), 0)
  const tax = subtotal * (num(content?.tax_rate) / 100)
  return { lines, subtotal, tax, total: subtotal + tax }
}

export function formatMoney(amount: number, currency: unknown) {
  const code = typeof currency === 'string' && currency.trim() ? currency.trim().toUpperCase() : 'USD'
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: code }).format(amount)
  } catch {
    return `${amount.toFixed(2)} ${code}`
  }
}

const STATUS_STYLES: Record<string, string> = {
  draft:   'bg-gray-100 text-gray-600 border-gray-200',
  sent:    'bg-blue-50 text-blue-700 border-blue-200',
  paid:    'bg-green-50 text-green-700 border-green-200',
  overdue: 'bg-red-50 text-red-700 border-red-200',
  void:    'bg-gray-50 text-gray-400 border-gray-200 line-through',
}

export function InvoiceStatusBadge({ status }: { status: unknown }) {
  const s = typeof status === 'string' ? status : 'draft'
  return (
    <span className={`text-xs px-2 py-0.5 rounded-full border capitalize ${STATUS_STYLES[s] ?? STATUS_STYLES.draft}`}>
      {s}
    </span>
  )
}

function formatDate(value: unknown) {
  if (typeof value !== 'string' || !value) return null
  const d = new Date(`${value}T00:00:00`)
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString()
}

export function InvoiceView({ content }: { content: Record<string, unknown> | null }) {
  const { lines, subtotal, tax, total } = invoiceTotals(content)
  const currency = content?.currency
  const str = (k: string) => (typeof content?.[k] === 'string' ? (content[k] as string) : '')
  const issued = formatDate(content?.issued_at)
  const due = formatDate(content?.due_at)
  const taxRate = num(content?.tax_rate)

  return (
    <div className="border rounded-xl bg-white overflow-hidden">
      <div className="flex items-start justify-between gap-4 p-5 border-b bg-gray-50">
        <div>
          <p className="text-lg font-semibold text-gray-900">
            🧾 Invoice {str('number') && <span className="text-gray-500">#{str('number')}</span>}
          </p>
          <div className="text-xs text-gray-500 mt-1 space-x-3">
            {issued && <span>Issued {issued}</span>}
            {due && <span>Due {due}</span>}
          </div>
        </div>
        <InvoiceStatusBadge status={content?.status} />
      </div>

      <div className="grid grid-cols-2 gap-4 p-5 text-sm">
        <div>
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">From</p>
          <p className="text-gray-800 whitespace-pre-wrap">{str('from') || '—'}</p>
        </div>
        <div>
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1">Bill to</p>
          <p className="text-gray-800 whitespace-pre-wrap">{str('bill_to') || '—'}</p>
        </div>
      </div>

      <table className="w-full text-sm">
        <thead className="bg-gray-50 border-y">
          <tr>
            <th className="text-left px-5 py-2 font-medium text-gray-600">Description</th>
            <th className="text-right px-3 py-2 font-medium text-gray-600">Qty</th>
            <th className="text-right px-3 py-2 font-medium text-gray-600">Unit price</th>
            <th className="text-right px-5 py-2 font-medium text-gray-600">Amount</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i} className="border-b last:border-0">
              <td className="px-5 py-2 text-gray-800">{l.description}</td>
              <td className="px-3 py-2 text-right text-gray-600">{num(l.quantity)}</td>
              <td className="px-3 py-2 text-right text-gray-600">{formatMoney(num(l.unit_price), currency)}</td>
              <td className="px-5 py-2 text-right text-gray-800">
                {formatMoney(num(l.quantity) * num(l.unit_price), currency)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="border-t p-5 flex justify-end">
        <dl className="w-64 text-sm space-y-1">
          <div className="flex justify-between text-gray-600">
            <dt>Subtotal</dt><dd>{formatMoney(subtotal, currency)}</dd>
          </div>
          {taxRate > 0 && (
            <div className="flex justify-between text-gray-600">
              <dt>Tax ({taxRate}%)</dt><dd>{formatMoney(tax, currency)}</dd>
            </div>
          )}
          <div className="flex justify-between font-semibold text-gray-900 border-t pt-1">
            <dt>Total</dt><dd>{formatMoney(total, currency)}</dd>
          </div>
        </dl>
      </div>

      {str('notes') && (
        <p className="px-5 pb-5 text-xs text-gray-500 whitespace-pre-wrap">{str('notes')}</p>
      )}
    </div>
  )
}
