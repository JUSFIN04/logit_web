import { z } from 'zod'

export async function sendJson(url: string, method: string, body: unknown) {
  const response = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data: unknown = await response.json()
  if (!response.ok) {
    const parsed = z.object({ error: z.string() }).safeParse(data)
    throw new Error(parsed.success ? parsed.data.error : 'Request failed')
  }
  return data
}
