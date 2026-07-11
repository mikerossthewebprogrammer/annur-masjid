import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import bcrypt from 'bcryptjs'

import { createDatabase } from '../db.js'
import { createApp } from '../index.js'
import { signToken } from '../auth.js'

const APP_ORIGIN = 'https://masjid.example'
const PASSWORD = 'Long unique passphrase 2026!'
const LEGACY_SECRET = 'test-only-legacy-jwt-secret-at-least-32-bytes'
const createdAt = '2026-07-11T00:00:00.000Z'

async function start(options = {}) {
  const database = createDatabase(':memory:', { seed: false })
  const insert = database.prepare('INSERT INTO users (username,password_hash,role,active,created_at) VALUES (?,?,?,?,?)')
  insert.run('admin', bcrypt.hashSync(PASSWORD, 10), 'admin', 1, createdAt)
  insert.run('editor', bcrypt.hashSync(PASSWORD, 10), 'editor', 1, createdAt)
  const env = {
    NODE_ENV: 'production',
    APP_ORIGIN,
    SESSION_CSRF_SECRET: 'test-only-csrf-secret-with-at-least-32-bytes',
    JWT_SECRET: LEGACY_SECRET,
    AUTH_ACCEPT_LEGACY_BEARER: 'false',
    ...options.env,
  }
  const app = createApp(database, { ...options, env, loginRateLimit: { limit: 100 } })
  const server = app.listen(0)
  await once(server, 'listening')
  return {
    app,
    database,
    server,
    baseUrl: `http://127.0.0.1:${server.address().port}`,
  }
}

async function stop(running) {
  running.server.close()
  await once(running.server, 'close')
  running.database.close()
}

async function request(running, path, options = {}) {
  return fetch(`${running.baseUrl}${path}`, {
    ...options,
    headers: { origin: APP_ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...options.headers },
  })
}

function cookieFrom(response) {
  const setCookie = response.headers.get('set-cookie') || ''
  const match = setCookie.match(/(?:__Host-annur_session|annur_session)=([^;]+)/)
  assert.ok(match, `session cookie missing from ${setCookie}`)
  return { header: setCookie, cookie: match[0], value: match[1] }
}

async function login(running, username = 'admin', password = PASSWORD, cookie = null) {
  const response = await request(running, '/api/auth/login', {
    method: 'POST',
    headers: cookie ? { cookie } : {},
    body: JSON.stringify({ username, password }),
  })
  const body = await response.json()
  return { response, body, ...cookieFrom(response) }
}

function sessionHeaders(loginResult, overrides = {}) {
  return {
    cookie: loginResult.cookie,
    'x-client-auth-version': '2',
    'x-csrf-token': loginResult.body.csrfToken,
    ...overrides,
  }
}

test('production login issues only a hashed opaque session with strict host cookie attributes', async () => {
  const running = await start()
  try {
    const result = await login(running)
    assert.equal(result.response.status, 200)
    assert.ok(result.body.csrfToken)
    assert.equal(result.body.token, undefined)
    assert.match(result.header, /^__Host-annur_session=/)
    assert.match(result.header, /HttpOnly/i)
    assert.match(result.header, /Secure/i)
    assert.match(result.header, /SameSite=Strict/i)
    assert.match(result.header, /Path=\//i)
    assert.doesNotMatch(result.header, /Domain=/i)
    const stored = running.database.prepare('SELECT token_hash, csrf_hash, revoked_at FROM sessions').get()
    assert.match(stored.token_hash, /^[a-f0-9]{64}$/)
    assert.notEqual(stored.token_hash, result.value)
    assert.match(stored.csrf_hash, /^[a-f0-9]{64}$/)
    assert.equal(stored.revoked_at, null)

    const restored = await request(running, '/api/auth/session', { headers: { cookie: result.cookie } })
    assert.equal(restored.status, 200)
    const restoredBody = await restored.json()
    assert.equal(restoredBody.user.username, 'admin')
    assert.equal(restoredBody.csrfToken, result.body.csrfToken)
  } finally {
    await stop(running)
  }
})

test('development cookie is localhost-compatible without weakening production attributes', async () => {
  const running = await start({ env: { NODE_ENV: 'development', AUTH_ACCEPT_LEGACY_BEARER: 'true' } })
  try {
    const result = await login(running)
    assert.match(result.header, /^annur_session=/)
    assert.match(result.header, /HttpOnly/i)
    assert.match(result.header, /SameSite=Strict/i)
    assert.doesNotMatch(result.header, /; Secure/i)
    assert.equal(result.body.token, undefined)
  } finally {
    await stop(running)
  }
})

test('cookie mutations require matching CSRF, exact origin, and same-site fetch metadata', async () => {
  const running = await start()
  try {
    const first = await login(running)
    const second = await login(running, 'editor')
    const transaction = {
      date: '2026-07-11', type: 'in', category: 'Donation', desc: 'Gift', by: 'Donor', amount: 100,
    }
    const missing = await request(running, '/api/transactions', {
      method: 'POST', headers: { cookie: first.cookie, 'x-client-auth-version': '2' }, body: JSON.stringify(transaction),
    })
    assert.equal(missing.status, 403)
    assert.equal(running.database.prepare('SELECT COUNT(*) AS n FROM transactions').get().n, 0)

    const mismatched = await request(running, '/api/transactions', {
      method: 'POST', headers: sessionHeaders(first, { 'x-csrf-token': second.body.csrfToken }), body: JSON.stringify(transaction),
    })
    assert.equal(mismatched.status, 403)

    const disallowed = await request(running, '/api/transactions', {
      method: 'POST', headers: sessionHeaders(first, { origin: 'https://evil.example' }), body: JSON.stringify(transaction),
    })
    assert.equal(disallowed.status, 403)

    const crossSite = await request(running, '/api/transactions', {
      method: 'POST', headers: sessionHeaders(first, { 'sec-fetch-site': 'cross-site' }), body: JSON.stringify(transaction),
    })
    assert.equal(crossSite.status, 403)

    const allowed = await request(running, '/api/transactions', {
      method: 'POST', headers: sessionHeaders(first, { 'sec-fetch-site': 'same-origin' }), body: JSON.stringify(transaction),
    })
    assert.equal(allowed.status, 201)
    assert.equal(running.database.prepare('SELECT COUNT(*) AS n FROM transactions').get().n, 1)
  } finally {
    await stop(running)
  }
})

test('global CSRF middleware covers every authenticated mutation route', async () => {
  const running = await start()
  try {
    const auth = await login(running)
    const routes = running.app._router.stack
      .filter((layer) => layer.route)
      .flatMap((layer) => Object.keys(layer.route.methods)
        .filter((method) => ['post', 'put', 'patch', 'delete'].includes(method))
        .map((method) => ({ method, path: layer.route.path })))
      // Browser CSP reports are unauthenticated telemetry with separate exact-origin,
      // content-type, size, and per-IP abuse controls.
      .filter((route) => !['/api/auth/login', '/api/security/csp-report'].includes(route.path))
    assert.ok(routes.length >= 17)
    for (const route of routes) {
      assert.equal(typeof route.path, 'string', `unexpected mutation route shape: ${String(route.path)}`)
      const path = route.path.replace(/:[^/]+/g, '1')
      const response = await request(running, path, {
        method: route.method.toUpperCase(),
        headers: { cookie: auth.cookie, 'x-client-auth-version': '2' },
        body: JSON.stringify({}),
      })
      assert.equal(response.status, 403, `${route.method.toUpperCase()} ${route.path} bypassed CSRF`)
    }
  } finally {
    await stop(running)
  }
})

test('logout, idle expiry, and absolute expiry revoke server-side sessions', async () => {
  const running = await start()
  try {
    const auth = await login(running)
    const logout = await request(running, '/api/auth/logout', {
      method: 'POST', headers: sessionHeaders(auth), body: JSON.stringify({}),
    })
    assert.equal(logout.status, 200)
    assert.match(logout.headers.get('set-cookie') || '', /Max-Age=0|Expires=Thu, 01 Jan 1970/i)
    assert.ok(running.database.prepare('SELECT revoked_at FROM sessions ORDER BY created_at DESC LIMIT 1').get().revoked_at)
    assert.equal((await request(running, '/api/auth/session', { headers: { cookie: auth.cookie } })).status, 401)

    const idle = await login(running)
    running.database.prepare("UPDATE sessions SET idle_expires_at='2000-01-01T00:00:00.000Z' WHERE revoked_at IS NULL").run()
    assert.equal((await request(running, '/api/auth/session', { headers: { cookie: idle.cookie } })).status, 401)

    const absolute = await login(running)
    running.database.prepare("UPDATE sessions SET absolute_expires_at='2000-01-01T00:00:00.000Z' WHERE revoked_at IS NULL").run()
    assert.equal((await request(running, '/api/auth/session', { headers: { cookie: absolute.cookie } })).status, 401)
  } finally {
    await stop(running)
  }
})

test('password and administrator account changes immediately revoke prior sessions', async () => {
  const running = await start()
  try {
    const admin = await login(running)
    const passwordChange = await request(running, '/api/auth/password', {
      method: 'POST',
      headers: sessionHeaders(admin),
      body: JSON.stringify({ currentPassword: PASSWORD, newPassword: 'Another unique passphrase 2026!' }),
    })
    assert.equal(passwordChange.status, 200)
    assert.equal((await request(running, '/api/auth/session', { headers: { cookie: admin.cookie } })).status, 401)

    const reloggedAdmin = await login(running, 'admin', 'Another unique passphrase 2026!')
    const editor = await login(running, 'editor')
    const deactivate = await request(running, '/api/users/2', {
      method: 'PATCH', headers: sessionHeaders(reloggedAdmin), body: JSON.stringify({ active: false }),
    })
    assert.equal(deactivate.status, 200)
    assert.equal((await request(running, '/api/auth/session', { headers: { cookie: editor.cookie } })).status, 401)
  } finally {
    await stop(running)
  }
})

test('authenticated login rotates the session and invalidates the presented identifier', async () => {
  const running = await start()
  try {
    const first = await login(running)
    const second = await login(running, 'admin', PASSWORD, first.cookie)
    assert.notEqual(second.value, first.value)
    assert.equal((await request(running, '/api/auth/session', { headers: { cookie: first.cookie } })).status, 401)
    assert.equal((await request(running, '/api/auth/session', { headers: { cookie: second.cookie } })).status, 200)
  } finally {
    await stop(running)
  }
})

test('legacy bearer compatibility is bounded and cutover forces cached clients to upgrade', async () => {
  const compatible = await start({ env: { AUTH_ACCEPT_LEGACY_BEARER: 'true' } })
  try {
    const token = signToken({ id: 1, username: 'admin', role: 'admin' }, LEGACY_SECRET)
    const me = await request(compatible, '/api/auth/me', { headers: { authorization: `Bearer ${token}` } })
    assert.equal(me.status, 200)
    const mutation = await request(compatible, '/api/transactions', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify({ date: '2026-07-11', type: 'in', category: 'Donation', desc: 'Gift', by: 'Donor', amount: 100 }),
    })
    assert.equal(mutation.status, 201)

    const firstSession = await login(compatible)
    assert.equal(firstSession.body.token, undefined)
    const firstToken = signToken({ id: 1, username: 'admin', role: 'admin' }, LEGACY_SECRET)
    const rotatedResponse = await request(compatible, '/api/auth/login', {
      method: 'POST',
      headers: { cookie: firstSession.cookie, authorization: `Bearer ${firstToken}` },
      body: JSON.stringify({ username: 'admin', password: PASSWORD }),
    })
    assert.equal(rotatedResponse.status, 200)
    const rotated = cookieFrom(rotatedResponse)
    assert.notEqual(rotated.value, firstSession.value)
    assert.equal((await request(compatible, '/api/auth/session', { headers: { cookie: firstSession.cookie } })).status, 401)
    assert.equal((await request(compatible, '/api/auth/session', { headers: { cookie: rotated.cookie } })).status, 200)
  } finally {
    await stop(compatible)
  }

  const cutover = await start()
  try {
    const token = signToken({ id: 1, username: 'admin', role: 'admin' }, LEGACY_SECRET)
    const response = await request(cutover, '/api/auth/me', { headers: { authorization: `Bearer ${token}` } })
    assert.equal(response.status, 426)
    assert.equal((await response.json()).code, 'CLIENT_UPGRADE_REQUIRED')
    assert.match(response.headers.get('clear-site-data') || '', /cache/)
  } finally {
    await stop(cutover)
  }
})

test('all unsafe requests require exact Origin and valid Fetch Metadata, including login and legacy bearer writes', async () => {
  const running = await start({ env: { AUTH_ACCEPT_LEGACY_BEARER: 'true' } })
  try {
    const noOrigin = await fetch(`${running.baseUrl}/api/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
      body: JSON.stringify({ username: 'admin', password: PASSWORD }),
    })
    assert.equal(noOrigin.status, 403)
    assert.equal((await noOrigin.json()).code, 'ORIGIN_REQUIRED')

    const noMetadata = await fetch(`${running.baseUrl}/api/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: APP_ORIGIN },
      body: JSON.stringify({ username: 'admin', password: PASSWORD }),
    })
    assert.equal(noMetadata.status, 403)
    assert.equal((await noMetadata.json()).code, 'FETCH_METADATA_REQUIRED')

    const token = signToken({ id: 1, username: 'admin', role: 'admin' }, LEGACY_SECRET)
    const bearerNoOrigin = await fetch(`${running.baseUrl}/api/transactions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
      body: JSON.stringify({ date: '2026-07-11', type: 'in', category: 'Donation', desc: 'Gift', by: 'Donor', amount: 100 }),
    })
    assert.equal(bearerNoOrigin.status, 403)
    assert.equal(running.database.prepare('SELECT COUNT(*) AS n FROM transactions').get().n, 0)
  } finally {
    await stop(running)
  }
})

test('production legacy acceptance fails closed without an explicit strong JWT secret', () => {
  const database = createDatabase(':memory:', { seed: false })
  try {
    assert.throws(() => createApp(database, {
      env: {
        NODE_ENV: 'production', APP_ORIGIN, SESSION_CSRF_SECRET: 'test-only-csrf-secret-with-at-least-32-bytes',
        AUTH_ACCEPT_LEGACY_BEARER: 'true', JWT_SECRET: 'weak',
      },
    }), /strong explicit JWT_SECRET/)
    assert.doesNotThrow(() => createApp(database, {
      env: {
        NODE_ENV: 'production', APP_ORIGIN, SESSION_CSRF_SECRET: 'test-only-csrf-secret-with-at-least-32-bytes',
        AUTH_ACCEPT_LEGACY_BEARER: 'false',
      },
    }))
  } finally {
    database.close()
  }
})

test('allowed CORS is exact and credentialed while disallowed origins cannot mutate', async () => {
  const running = await start()
  try {
    const allowed = await fetch(`${running.baseUrl}/api/auth/session`, {
      method: 'OPTIONS',
      headers: { origin: APP_ORIGIN, 'access-control-request-method': 'GET' },
    })
    assert.equal(allowed.headers.get('access-control-allow-origin'), APP_ORIGIN)
    assert.equal(allowed.headers.get('access-control-allow-credentials'), 'true')
    const denied = await fetch(`${running.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: PASSWORD }),
    })
    assert.equal(denied.status, 403)
  } finally {
    await stop(running)
  }
})
