import { NextResponse } from 'next/server'
import { z } from 'zod'

export async function readInput<T>(request: Request, schema: z.ZodType<T>) {
  const text = await request.text()
  if (text.length > 200000) {
    return { response: NextResponse.json({ error: 'Request is too large' }, { status: 413 }) }
  }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    return { response: NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }) }
  }
  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    return { response: NextResponse.json({ error: 'Invalid input', details: parsed.error.flatten() }, { status: 400 }) }
  }
  return { data: parsed.data }
}

export function databaseError(error: { code?: string; message: string }) {
  const status = error.code === '42501' ? 403
    : error.code === 'P0001' || error.code?.startsWith('22') || error.code?.startsWith('23') ? 400 : 500
  if (status === 500) console.error('Database operation failed:', error)
  return NextResponse.json({ error: status === 500 ? 'Unable to complete the operation' : error.message }, { status })
}
