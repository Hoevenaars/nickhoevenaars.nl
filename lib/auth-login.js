import { createClient } from '@supabase/supabase-js'
import { getAnonKey, getUrl } from './supabase.js'
import { sendResendEmail } from './resend.js'
import {
  GENERIC_LOGIN_ERROR,
  LOCKOUT_ERROR,
  PROJECT_NAME,
  SECURITY_EMAIL,
  SESSION_TTL_MS
} from './auth-constants.js'
import { hashToken, newSessionToken } from './auth-crypto.js'
import { clientIp } from './auth-ip.js'
import { appendSetCookie, serializeSessionCookie } from './auth-cookie.js'
import { lockoutEmail, lockoutUntil, shouldLock, windowStart } from './auth-lockout.js'
import { createSupabaseAuthStore } from './auth-store.js'
import { json } from './http.js'

function anonAuthClient() {
  return createClient(getUrl(), getAnonKey(), {
    auth: { persistSession: false, autoRefreshToken: false }
  })
}

function userAgent(req) {
  const headers = req.headers || {}
  return String(headers['user-agent'] || headers['User-Agent'] || '').slice(0, 300)
}

async function audit(store, row) {
  try {
    await store.insertAudit(row)
  } catch (err) {
    console.error('auth audit failed', err)
  }
}

async function sendLockoutEmail(store, lockout, mailer) {
  if (lockout.email_sent_at) return false
  const claimed = await store.claimLockoutEmail(lockout.id)
  if (!claimed) return false
  const mail = lockoutEmail({
    projectName: PROJECT_NAME,
    ip: lockout.ip,
    lockedAt: lockout.locked_at || new Date().toISOString(),
    lockedUntil: lockout.locked_until
  })
  try {
    await mailer({
      to: SECURITY_EMAIL,
      subject: mail.subject,
      text: mail.text,
      html: mail.text.replace(/\n/g, '<br>'),
      idempotencyKey: `admin-lockout/${lockout.id}`
    })
    await store.markLockoutEmail(lockout.id, { sent: true })
    return true
  } catch (err) {
    await store.markLockoutEmail(lockout.id, { sent: false, errorMessage: err.message || 'send failed' })
    throw err
  }
}

export function createLoginHandler({
  store,
  signIn,
  mailer,
  now = () => Date.now()
} = {}) {
  return async function handler(req, res) {
    if (req.method !== 'POST') {
      return json(res, 405, { ok: false, error: 'Methode niet toegestaan.' })
    }

    const authStore = store || createSupabaseAuthStore()
    const doSignIn = signIn || (async ({ email, password }) => {
      const sb = anonAuthClient()
      return sb.auth.signInWithPassword({ email, password })
    })
    const sendMail = mailer || sendResendEmail
    const ip = clientIp(req)
    const email = String(req.body?.email || '').trim().toLowerCase()
    const password = String(req.body?.password || '')
    const ua = userAgent(req)
    const ts = now()

    try {
      if (!email || !password) {
        return json(res, 400, { ok: false, error: GENERIC_LOGIN_ERROR })
      }

      await authStore.liftExpiredLockouts(ip)
      const active = await authStore.getActiveLockout(ip)
      if (active) {
        await authStore.recordAttempt({
          ip, email, success: false, failure_reason: 'locked', user_agent: ua
        })
        await audit(authStore, {
          event: 'login_blocked_lockout',
          ip,
          email,
          detail: { locked_until: active.locked_until }
        })
        if (!active.email_sent_at) {
          try { await sendLockoutEmail(authStore, active, sendMail) } catch (err) {
            console.error('lockout email retry failed', err)
          }
        }
        return json(res, 429, { ok: false, error: LOCKOUT_ERROR, locked: true })
      }

      const result = await doSignIn({ email, password })
      const user = result?.data?.user || null
      const session = result?.data?.session || null
      const signInError = result?.error || null

      if (signInError || !user || !session) {
        await authStore.recordAttempt({
          ip, email, success: false, failure_reason: 'invalid_credentials', user_agent: ua
        })
        await audit(authStore, { event: 'login_failed', ip, email, detail: { reason: 'invalid_credentials' } })
        const successAt = await authStore.lastSuccessAt(ip)
        const failures = await authStore.countRecentFailures(ip, windowStart(ts), successAt)
        if (shouldLock(failures)) {
          const lockout = await authStore.createLockout({ ip, locked_until: lockoutUntil(ts) })
          await audit(authStore, {
            event: 'lockout_started',
            ip,
            email,
            detail: { locked_until: lockout.locked_until, lockout_id: lockout.id }
          })
          try {
            await sendLockoutEmail(authStore, lockout, sendMail)
            await audit(authStore, { event: 'lockout_email_sent', ip, email, detail: { lockout_id: lockout.id } })
          } catch (err) {
            console.error('lockout email failed', err)
            await audit(authStore, {
              event: 'lockout_email_failed',
              ip,
              email,
              detail: { lockout_id: lockout.id, error: err.message }
            })
          }
          return json(res, 429, { ok: false, error: LOCKOUT_ERROR, locked: true })
        }
        return json(res, 401, { ok: false, error: GENERIC_LOGIN_ERROR })
      }

      const admin = await authStore.isAdmin(user.id)
      if (!admin) {
        await authStore.recordAttempt({
          ip, email, success: false, failure_reason: 'not_admin', user_agent: ua
        })
        await audit(authStore, {
          event: 'login_denied_not_admin',
          ip,
          email,
          user_id: user.id,
          detail: {}
        })
        return json(res, 403, { ok: false, error: 'Dit account heeft geen toegang tot de admin.' })
      }

      await authStore.recordAttempt({
        ip, email, success: true, failure_reason: null, user_agent: ua
      })
      const token = newSessionToken()
      const expires = new Date(ts + SESSION_TTL_MS).toISOString()
      await authStore.createSession({
        token_hash: hashToken(token),
        user_id: user.id,
        ip,
        user_agent: ua,
        expires_at: expires
      })
      await audit(authStore, {
        event: 'login_success',
        ip,
        email,
        user_id: user.id,
        detail: { expires_at: expires }
      })
      appendSetCookie(res, serializeSessionCookie(token))
      return json(res, 200, {
        ok: true,
        user: { id: user.id, email: user.email },
        access_token: session.access_token,
        refresh_token: session.refresh_token,
        expires_at: expires
      })
    } catch (err) {
      console.error(err)
      return json(res, err.status || 500, { ok: false, error: 'Inloggen is tijdelijk niet beschikbaar.' })
    }
  }
}
