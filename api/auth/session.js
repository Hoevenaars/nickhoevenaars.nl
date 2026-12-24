import { json } from '../../lib/http.js'
import { resolveServerSession } from '../../lib/admin-auth.js'

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return json(res, 405, { ok: false, error: 'Methode niet toegestaan.' })
  }
  try {
    const session = await resolveServerSession(req)
    if (!session) return json(res, 401, { ok: false, authenticated: false })
    return json(res, 200, {
      ok: true,
      authenticated: true,
      user_id: session.user_id,
      expires_at: session.expires_at
    })
  } catch (err) {
    console.error(err)
    return json(res, 500, { ok: false, authenticated: false, error: 'Sessiecontrole mislukt.' })
  }
}
