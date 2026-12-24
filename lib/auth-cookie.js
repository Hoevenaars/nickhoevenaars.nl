import { SESSION_COOKIE, SESSION_TTL_MS } from './auth-constants.js'

export function parseCookies(header) {
  const out = {}
  String(header || '').split(';').forEach((part) => {
    const idx = part.indexOf('=')
    if (idx === -1) return
    const key = part.slice(0, idx).trim()
    const value = part.slice(idx + 1).trim()
    if (key) out[key] = decodeURIComponent(value)
  })
  return out
}

export function readSessionToken(req) {
  const header = req?.headers?.cookie || req?.headers?.Cookie || ''
  return parseCookies(header)[SESSION_COOKIE] || ''
}

export function readSessionTokenFromRequest(request) {
  return parseCookies(request.headers.get('cookie') || '')[SESSION_COOKIE] || ''
}

function cookieSecure() {
  return process.env.VERCEL === '1' || process.env.NODE_ENV === 'production'
}

export function serializeSessionCookie(token, { maxAgeSec = Math.floor(SESSION_TTL_MS / 1000), clear = false } = {}) {
  const parts = [
    `${SESSION_COOKIE}=${clear ? '' : encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${clear ? 0 : maxAgeSec}`
  ]
  if (cookieSecure()) parts.push('Secure')
  return parts.join('; ')
}

export function appendSetCookie(res, cookie) {
  const prev = typeof res.getHeader === 'function' ? res.getHeader('Set-Cookie') : undefined
  if (!prev) {
    res.setHeader('Set-Cookie', cookie)
    return
  }
  const list = Array.isArray(prev) ? prev.concat(cookie) : [prev, cookie]
  res.setHeader('Set-Cookie', list)
}
