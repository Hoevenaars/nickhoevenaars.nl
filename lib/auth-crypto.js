import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

export function hashToken(token) {
  return createHash('sha256').update(String(token || ''), 'utf8').digest('hex')
}

export function newSessionToken() {
  return randomBytes(32).toString('hex')
}

export function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''))
  const right = Buffer.from(String(b || ''))
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}
