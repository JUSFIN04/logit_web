import { createHash, randomBytes } from 'node:crypto'

export function newBearerToken() {
  return randomBytes(32).toString('base64url')
}

export function hashBearerToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}
