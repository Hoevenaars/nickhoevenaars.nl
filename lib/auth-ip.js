export function normalizeIp(value) {
  const raw = String(value || '').trim()
  if (!raw) return 'unknown'
  if (raw.startsWith('::ffff:')) return raw.slice(7)
  return raw
}

export function ipFromHeaders(headers = {}) {
  const get = (name) => {
    if (typeof headers.get === 'function') return headers.get(name) || ''
    const direct = headers[name] || headers[name.toLowerCase()]
    if (typeof direct === 'string') return direct
    const found = Object.entries(headers).find(([key]) => key.toLowerCase() === name.toLowerCase())
    return found && typeof found[1] === 'string' ? found[1] : ''
  }
  const forwarded = get('x-forwarded-for') || get('x-vercel-forwarded-for') || get('x-real-ip')
  const first = String(forwarded).split(',')[0]
  return normalizeIp(first)
}

export function clientIp(req) {
  return ipFromHeaders(req?.headers || {})
}
