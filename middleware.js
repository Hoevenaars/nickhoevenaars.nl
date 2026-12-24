import { hashToken } from './lib/auth-crypto.js'
import { readSessionTokenFromRequest } from './lib/auth-cookie.js'
import { getServiceKey, getUrl } from './lib/supabase.js'

export const config = {
  runtime: 'nodejs',
  matcher: ['/admin', '/admin/:path*', '/finance', '/finance/:path*', '/api/mail-send', '/api/mail-status']
}

async function sessionIsValid(token) {
  const key = getServiceKey()
  if (!token || !key) return false
  const hash = hashToken(token)
  const url = `${getUrl()}/rest/v1/nh_auth_sessions?token_hash=eq.${encodeURIComponent(hash)}&revoked_at=is.null&expires_at=gt.${encodeURIComponent(new Date().toISOString())}&select=user_id`
  const res = await fetch(url, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`
    }
  })
  if (!res.ok) return false
  const rows = await res.json().catch(() => [])
  const userId = rows?.[0]?.user_id
  if (!userId) return false
  const adminRes = await fetch(`${getUrl()}/rest/v1/nh_admins?user_id=eq.${encodeURIComponent(userId)}&select=user_id`, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`
    }
  })
  if (!adminRes.ok) return false
  const admins = await adminRes.json().catch(() => [])
  return Boolean(admins?.[0]?.user_id)
}

export default async function middleware(request) {
  const url = new URL(request.url)
  const path = url.pathname
  const token = readSessionTokenFromRequest(request)
  const authed = await sessionIsValid(token)

  if (path === '/api/mail-send' || path === '/api/mail-status') {
    if (!authed) {
      return new Response(JSON.stringify({ ok: false, error: 'Niet ingelogd.' }), {
        status: 401,
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
      })
    }
    return
  }

  if (path === '/admin' || path === '/admin/' || path.startsWith('/admin/')) {
    return
  }

  if (path === '/finance/login' || path === '/finance/login/') {
    if (authed) return Response.redirect(new URL('/finance/', request.url), 302)
    return
  }

  if (path === '/finance' || path.startsWith('/finance/')) {
    if (!authed) return Response.redirect(new URL('/finance/login', request.url), 302)
  }
}
