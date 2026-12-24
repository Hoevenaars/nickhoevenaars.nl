import { bearerToken, json } from './http.js'
import { userClient } from './supabase.js'
import { hashToken } from './auth-crypto.js'
import { readSessionToken } from './auth-cookie.js'
import { createSupabaseAuthStore } from './auth-store.js'

export async function resolveServerSession(req, store) {
  const token = readSessionToken(req)
  if (!token) return null
  const authStore = store || createSupabaseAuthStore()
  const session = await authStore.getSessionByHash(hashToken(token))
  if (!session) return null
  const admin = await authStore.isAdmin(session.user_id)
  if (!admin) return null
  return session
}

export async function requireAdmin(req, { store } = {}) {
  const authStore = store || createSupabaseAuthStore()
  const serverSession = await resolveServerSession(req, authStore)
  if (!serverSession) {
    const err = new Error('Niet ingelogd.')
    err.status = 401
    throw err
  }

  const token = bearerToken(req)
  if (token) {
    const sb = userClient(token)
    const { data: { user }, error } = await sb.auth.getUser(token)
    if (error || !user || user.id !== serverSession.user_id) {
      const err = new Error('Niet ingelogd.')
      err.status = 401
      throw err
    }
    const { data, error: adminErr } = await sb.from('nh_admins').select('user_id').limit(1)
    if (adminErr || !data?.length) {
      const err = new Error('Dit account heeft geen toegang tot de admin.')
      err.status = 403
      throw err
    }
    return { sb, user, session: serverSession }
  }

  return { sb: null, user: { id: serverSession.user_id }, session: serverSession }
}

export async function requireAdminJson(req, res, options) {
  try {
    return await requireAdmin(req, options)
  } catch (err) {
    json(res, err.status || 401, { ok: false, error: err.message || 'Niet ingelogd.' })
    return null
  }
}
