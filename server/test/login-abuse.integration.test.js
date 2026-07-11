import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import bcrypt from 'bcryptjs'

import { createDatabase } from '../db.js'
import { createApp } from '../index.js'
import { signToken } from '../auth.js'
import { clientRateLimitKeys } from '../security/rate-limit.js'

const createdAt = '2026-07-11T00:00:00.000Z'

async function listen(database, options = {}) {
  const server = createApp(database, options).listen(0)
  await once(server, 'listening')
  return {
    server,
    baseUrl: `http://127.0.0.1:${server.address().port}`,
  }
}

async function close(server) {
  server.close()
  await once(server, 'close')
}

async function login(baseUrl, username, password, headers = {}) {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json', origin: 'http://localhost:5173', 'sec-fetch-site': 'same-origin', ...headers,
    },
    body: JSON.stringify({ username, password }),
  })
  return { status: response.status, body: await response.json() }
}

test('known and unknown failures are generic and account lockout is durable', async () => {
  const database = createDatabase(':memory:', { seed: false })
  database.prepare('INSERT INTO users (username,password_hash,role,active,created_at) VALUES (?,?,?,?,?)')
    .run('keeper', bcrypt.hashSync('Long unique passphrase 2026!', 10), 'admin', 1, createdAt)

  const first = await listen(database, { loginRateLimit: { limit: 100 } })
  try {
    const known = await login(first.baseUrl, 'keeper', 'wrong password')
    const unknown = await login(first.baseUrl, 'missing', 'wrong password')
    assert.equal(known.status, 401)
    assert.deepEqual(unknown, known)
    for (let attempt = 1; attempt < 5; attempt += 1) {
      await login(first.baseUrl, 'keeper', 'wrong password')
    }
    const state = database.prepare('SELECT failed_login_attempts, locked_until FROM users WHERE username=?').get('keeper')
    assert.equal(state.failed_login_attempts, 5)
    assert.ok(state.locked_until)
  } finally {
    await close(first.server)
  }

  const second = await listen(database, { loginRateLimit: { limit: 100 } })
  try {
    const blocked = await login(second.baseUrl, 'keeper', 'Long unique passphrase 2026!')
    assert.equal(blocked.status, 401)
    database.prepare("UPDATE users SET locked_until='2000-01-01T00:00:00.000Z' WHERE username='keeper'").run()
    const success = await login(second.baseUrl, 'keeper', 'Long unique passphrase 2026!')
    assert.equal(success.status, 200)
    assert.equal(success.body.token, undefined)
    const reset = database.prepare('SELECT failed_login_attempts, locked_until FROM users WHERE username=?').get('keeper')
    assert.equal(reset.failed_login_attempts, 0)
    assert.equal(reset.locked_until, null)
  } finally {
    await close(second.server)
    database.close()
  }
})

test('successful login can migrate bcrypt to Argon2id without removing bearer auth', async () => {
  const database = createDatabase(':memory:', { seed: false })
  database.prepare('INSERT INTO users (username,password_hash,role,active,created_at) VALUES (?,?,?,?,?)')
    .run('keeper', bcrypt.hashSync('Long unique passphrase 2026!', 10), 'admin', 1, createdAt)
  const running = await listen(database, {
    env: { PASSWORD_ARGON2_WRITES: 'true' },
    loginRateLimit: { limit: 100 },
  })
  try {
    const result = await login(running.baseUrl, 'keeper', 'Long unique passphrase 2026!')
    assert.equal(result.status, 200)
    assert.equal(result.body.token, undefined)
    const bearer = signToken({ id: 1, username: 'keeper', role: 'admin' })
    const me = await fetch(`${running.baseUrl}/api/auth/me`, { headers: { authorization: `Bearer ${bearer}` } })
    assert.equal(me.status, 200)
    assert.match(database.prepare("SELECT password_hash FROM users WHERE username='keeper'").get().password_hash, /^\$argon2id\$/)
  } finally {
    await close(running.server)
    database.close()
  }
})

test('every server password-write route applies the shared policy', async () => {
  const database = createDatabase(':memory:', { seed: false })
  database.prepare('INSERT INTO users (username,password_hash,role,active,created_at) VALUES (?,?,?,?,?)')
    .run('admin', bcrypt.hashSync('Long unique passphrase 2026!', 10), 'admin', 1, createdAt)
  const running = await listen(database, { loginRateLimit: { limit: 100 } })
  const token = signToken({ id: 1, username: 'admin', role: 'admin' })
  const authorized = (path, body, method = 'POST') => fetch(`${running.baseUrl}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      origin: 'http://localhost:5173',
      'sec-fetch-site': 'same-origin',
    },
    body: JSON.stringify(body),
  })
  try {
    assert.equal((await authorized('/api/users', {
      username: 'weak', password: 'password1234', role: 'editor',
    })).status, 400)
    const created = await authorized('/api/users', {
      username: 'new-user', password: 'Another unique passphrase 2026!', role: 'editor',
    })
    assert.equal(created.status, 201)
    const newUser = (await created.json()).user
    assert.match(database.prepare('SELECT password_hash FROM users WHERE id=?').get(newUser.id).password_hash, /^\$2[aby]\$/)
    assert.equal((await authorized(`/api/users/${newUser.id}`, {
      password: 'correct horse battery staple',
    }, 'PATCH')).status, 400)
    assert.equal((await authorized('/api/auth/password', {
      currentPassword: 'Long unique passphrase 2026!', newPassword: 'short',
    })).status, 400)
  } finally {
    await close(running.server)
    database.close()
  }
})

test('proxy-aware limiter persists IP failures and groups IPv6 at /56', async () => {
  assert.deepEqual(clientRateLimitKeys('2001:db8:abcd:12ff::99'), [
    'ip:2001:db8:abcd:12ff:0:0:0:99',
    'subnet:2001:db8:abcd:1200::/56',
  ])
  const database = createDatabase(':memory:', { seed: false })
  const running = await listen(database, {
    env: { TRUST_PROXY_HOPS: '1' },
    loginRateLimit: { limit: 2, windowMs: 60_000, blockMs: 60_000 },
  })
  const forwarded = { 'x-forwarded-for': '203.0.113.42' }
  try {
    assert.equal((await login(running.baseUrl, 'missing', 'wrong', forwarded)).status, 401)
    assert.equal((await login(running.baseUrl, 'missing', 'wrong', forwarded)).status, 401)
    const blocked = await login(running.baseUrl, 'missing', 'wrong', forwarded)
    assert.equal(blocked.status, 429)
    assert.deepEqual(blocked.body, { error: 'ভুল ইউজারনেম বা পাসওয়ার্ড' })
    assert.equal(database.prepare("SELECT attempt_count FROM login_rate_limits WHERE key='ip:203.0.113.42'").get().attempt_count, 3)
  } finally {
    await close(running.server)
    database.close()
  }
})
