import test from 'node:test'
import assert from 'node:assert/strict'
import {
  failuresInWindow,
  isLocked,
  lockoutEmail,
  lockoutUntil,
  shouldLock,
  windowStart
} from './auth-lockout.js'
import { ipFromHeaders, normalizeIp } from './auth-ip.js'
import { hashToken, newSessionToken } from './auth-crypto.js'
import { parseCookies, serializeSessionCookie } from './auth-cookie.js'
import { PROJECT_NAME } from './auth-constants.js'

test('locks after 3 failures and not before', () => {
  assert.equal(shouldLock(2), false)
  assert.equal(shouldLock(3), true)
})

test('counts only failures for the same IP inside 15 minutes', () => {
  const now = Date.parse('2026-12-24T12:00:00.000Z')
  const attempts = [
    { ip: '1.1.1.1', success: false, created_at: '2026-12-24T11:50:00.000Z' },
    { ip: '1.1.1.1', success: false, created_at: '2026-12-24T11:40:00.000Z' },
    { ip: '8.8.8.8', success: false, created_at: '2026-12-24T11:55:00.000Z' },
    { ip: '1.1.1.1', success: true, created_at: '2026-12-24T11:56:00.000Z' },
    { ip: '1.1.1.1', success: false, created_at: '2026-12-24T11:57:00.000Z' }
  ]
  const recent = failuresInWindow(attempts, { ip: '1.1.1.1', now, sinceSuccessAt: '2026-12-24T11:56:00.000Z' })
  assert.equal(recent.length, 1)
  assert.equal(windowStart(now), '2026-12-24T11:45:00.000Z')
  assert.equal(lockoutUntil(now), '2026-12-24T13:00:00.000Z')
})

test('active lockout ignores lifted or expired rows', () => {
  const now = Date.parse('2026-12-24T12:00:00.000Z')
  assert.equal(isLocked({ locked_until: '2026-12-24T12:30:00.000Z', lifted_at: null }, now), true)
  assert.equal(isLocked({ locked_until: '2026-12-24T11:30:00.000Z', lifted_at: null }, now), false)
  assert.equal(isLocked({ locked_until: '2026-12-24T12:30:00.000Z', lifted_at: '2026-12-24T12:01:00.000Z' }, now), false)
})

test('lockout email includes project, date, time, IP and lockout end', () => {
  const mail = lockoutEmail({
    projectName: PROJECT_NAME,
    ip: '203.0.113.10',
    lockedAt: '2026-12-24T12:00:00.000Z',
    lockedUntil: '2026-12-24T13:00:00.000Z'
  })
  assert.match(mail.subject, /nickhoevenaars\.nl/)
  assert.match(mail.text, /Project: nickhoevenaars\.nl/)
  assert.match(mail.text, /Datum:/)
  assert.match(mail.text, /Tijd:/)
  assert.match(mail.text, /IP-adres: 203\.0\.113\.10/)
  assert.match(mail.text, /Blokkade tot:/)
  assert.match(mail.text, /niet vergrendeld/)
})

test('reads the first forwarded IP and normalizes IPv4-mapped values', () => {
  assert.equal(normalizeIp('::ffff:203.0.113.9'), '203.0.113.9')
  assert.equal(ipFromHeaders({ 'x-forwarded-for': '203.0.113.9, 10.0.0.1' }), '203.0.113.9')
  assert.equal(ipFromHeaders({}), 'unknown')
})

test('session tokens are hashed and cookies stay HttpOnly', () => {
  const token = newSessionToken()
  assert.equal(token.length, 64)
  assert.notEqual(hashToken(token), token)
  assert.equal(parseCookies('nh_admin_session=abc; other=1').nh_admin_session, 'abc')
  assert.match(serializeSessionCookie(token), /HttpOnly/)
  assert.match(serializeSessionCookie(token), /SameSite=Lax/)
})
