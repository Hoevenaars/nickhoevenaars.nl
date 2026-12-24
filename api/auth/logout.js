import { json } from '../../lib/http.js'
import { hashToken } from '../../lib/auth-crypto.js'
import { appendSetCookie, readSessionToken, serializeSessionCookie } from '../../lib/auth-cookie.js'
import { createSupabaseAuthStore } from '../../lib/auth-store.js'
import { clientIp } from '../../lib/auth-ip.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return json(res, 405, { ok: false, error: 'Methode niet toegestaan.' })
  }
  try {
    const store = createSupabaseAuthStore()
    const token = readSessionToken(req)
    if (token) {
      const hash = hashToken(token)
      const session = await store.getSessionByHash(hash)
      await store.revokeSession(hash)
      await store.insertAudit({
        event: 'logout',
        ip: clientIp(req),
        user_id: session?.user_id || null,
        detail: {}
      })
    }
    appendSetCookie(res, serializeSessionCookie('', { clear: true }))
    return json(res, 200, { ok: true })
  } catch (err) {
    console.error(err)
    appendSetCookie(res, serializeSessionCookie('', { clear: true }))
    return json(res, 200, { ok: true })
  }
}
