import test from 'node:test'
import assert from 'node:assert/strict'
import { createLoginHandler } from './auth-login.js'
import { createMemoryAuthStore } from './auth-store.js'
import { LOCKOUT_ERROR } from './auth-constants.js'
import mailStatus from '../api/mail-status.js'
import mailSend from '../api/mail-send.js'

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(key, value) { this.headers[key] = value },
    getHeader(key) { return this.headers[key] },
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this }
  }
}

function loginReq({ email = 'nhoevenaars@gmail.com', password = 'fout', ip = '203.0.113.10' } = {}) {
  return {
    method: 'POST',
    body: { email, password },
    headers: { 'x-forwarded-for': ip, 'user-agent': 'test' }
  }
}

test('three failed logins lock the IP and send exactly one security email', async () => {
  const store = createMemoryAuthStore()
  store.admins.add('user-1')
  const mails = []
  const handler = createLoginHandler({
    store,
    signIn: async () => ({ data: { user: null, session: null }, error: { message: 'bad' } }),
    mailer: async (payload) => { mails.push(payload) }
  })

  for (let i = 0; i < 3; i++) {
    const res = mockRes()
    await handler(loginReq(), res)
    if (i < 2) {
      assert.equal(res.statusCode, 401)
    } else {
      assert.equal(res.statusCode, 429)
      assert.equal(res.body.error, LOCKOUT_ERROR)
    }
  }

  const blocked = mockRes()
  await handler(loginReq(), blocked)
  assert.equal(blocked.statusCode, 429)
  assert.equal(mails.length, 1)
  assert.equal(mails[0].to, 'nhoevenaars@gmail.com')
  assert.match(mails[0].text, /nickhoevenaars\.nl/)
  assert.match(mails[0].text, /203\.0\.113\.10/)
  assert.equal(store.lockouts.length, 1)
  assert.equal(store.audit.some((row) => row.event === 'lockout_started'), true)
})

test('lockout is per IP and never locks another source', async () => {
  const store = createMemoryAuthStore()
  const handler = createLoginHandler({
    store,
    signIn: async () => ({ data: {}, error: { message: 'bad' } }),
    mailer: async () => {}
  })
  for (let i = 0; i < 3; i++) await handler(loginReq({ ip: '203.0.113.10' }), mockRes())
  const other = mockRes()
  await handler(loginReq({ ip: '198.51.100.20' }), other)
  assert.equal(other.statusCode, 401)
})

test('successful admin login sets a server session cookie', async () => {
  const store = createMemoryAuthStore()
  store.admins.add('user-1')
  const handler = createLoginHandler({
    store,
    signIn: async () => ({
      data: {
        user: { id: 'user-1', email: 'nhoevenaars@gmail.com' },
        session: { access_token: 'access', refresh_token: 'refresh' }
      },
      error: null
    }),
    mailer: async () => { throw new Error('must not send mail') }
  })
  const res = mockRes()
  await handler(loginReq({ password: 'goed' }), res)
  assert.equal(res.statusCode, 200)
  assert.equal(res.body.ok, true)
  assert.match(String(res.headers['Set-Cookie']), /nh_admin_session=/)
  assert.equal(store.sessions.length, 1)
  assert.equal(store.audit.at(-1).event, 'login_success')
})

test('admin APIs reject requests without a verified server session', async () => {
  const statusRes = mockRes()
  await mailStatus({ method: 'GET', headers: {} }, statusRes)
  assert.equal(statusRes.statusCode, 401)

  const sendRes = mockRes()
  await mailSend({ method: 'POST', headers: {}, body: {} }, sendRes)
  assert.equal(sendRes.statusCode, 401)
})
