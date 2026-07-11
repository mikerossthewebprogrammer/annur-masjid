import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import bcrypt from 'bcryptjs'

import { createDatabase } from '../db.js'
import { createApp } from '../index.js'
import { mfaConfig, totpCode } from '../security/mfa.js'

const ORIGIN = 'https://masjid.example'
const PASSWORD = 'Long unique passphrase 2026!'
const key = Buffer.alloc(32, 11).toString('base64')

test('production never enables MFA secret persistence without an explicit keyring', () => {
  const disabled = mfaConfig({ NODE_ENV: 'production', MFA_ENFORCEMENT_MODE: 'off' })
  assert.equal(disabled.available, false)
  assert.equal(disabled.keyring.size, 0)
  assert.throws(
    () => mfaConfig({ NODE_ENV: 'production', MFA_ENFORCEMENT_MODE: 'grace' }),
    /MFA_KEYRING_JSON/,
  )
})

async function start(mode = 'grace') {
  const database = createDatabase(':memory:', { seed: false })
  database.prepare('INSERT INTO users (username,password_hash,role,active,created_at) VALUES (?,?,?,?,?)')
    .run('admin', bcrypt.hashSync(PASSWORD, 10), 'admin', 1, new Date().toISOString())
  const app = createApp(database, {
    env: {
      NODE_ENV: 'production', APP_ORIGIN: ORIGIN,
      SESSION_CSRF_SECRET: 'test-only-csrf-secret-with-at-least-32-bytes',
      AUTH_ACCEPT_LEGACY_BEARER: 'false',
      MFA_ENFORCEMENT_MODE: mode,
      MFA_KEYRING_JSON: JSON.stringify({ 'test-v1': key }), MFA_ACTIVE_KEY_VERSION: 'test-v1',
      PORTABLE_EXPORT_PSEUDONYM_KEY: 'test-only-portable-export-key-at-least-32-bytes',
    },
    loginRateLimit: { limit: 100 },
  })
  const server = app.listen(0); await once(server, 'listening')
  return { database, server, baseUrl: `http://127.0.0.1:${server.address().port}` }
}

async function stop(running) {
  running.server.close(); await once(running.server, 'close'); running.database.close()
}

function request(running, path, options = {}) {
  return fetch(`${running.baseUrl}${path}`, {
    ...options,
    headers: { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...options.headers },
  })
}

function cookieFrom(response) {
  const match = (response.headers.get('set-cookie') || '').match(/(?:__Host-annur_session|annur_session)=([^;]+)/)
  assert.ok(match, 'session cookie missing')
  return match[0]
}

async function passwordLogin(running) {
  const response = await request(running, '/api/auth/login', {
    method: 'POST', body: JSON.stringify({ username: 'admin', password: PASSWORD }),
  })
  return { response, body: await response.json() }
}

async function enroll(running) {
  const login = await passwordLogin(running)
  assert.equal(login.body.authState, 'enrollment_required')
  assert.equal(login.response.headers.get('set-cookie'), null)
  const startedResponse = await request(running, '/api/auth/mfa/enroll', {
    method: 'POST', body: JSON.stringify({ challengeToken: login.body.challengeToken }),
  })
  const started = await startedResponse.json()
  const verifiedResponse = await request(running, '/api/auth/mfa/enroll/verify', {
    method: 'POST', body: JSON.stringify({ challengeToken: login.body.challengeToken, factorId: started.factorId, code: totpCode(started.secret) }),
  })
  assert.equal(verifiedResponse.status, 200)
  const verified = await verifiedResponse.json()
  const ackResponse = await request(running, '/api/auth/mfa/enroll/acknowledge', {
    method: 'POST', body: JSON.stringify({
      challengeToken: login.body.challengeToken, factorId: started.factorId,
      acknowledgementToken: verified.acknowledgementToken,
    }),
  })
  assert.equal(ackResponse.status, 200)
  const ack = await ackResponse.json()
  return { started, verified, ack, cookie: cookieFrom(ackResponse) }
}

test('admin enrollment encrypts the TOTP secret and requires recovery acknowledgement before a session', async () => {
  const running = await start()
  try {
    const login = await passwordLogin(running)
    const started = await (await request(running, '/api/auth/mfa/enroll', {
      method: 'POST', body: JSON.stringify({ challengeToken: login.body.challengeToken }),
    })).json()
    const stored = running.database.prepare('SELECT * FROM mfa_factors').get()
    assert.notEqual(stored.secret_ciphertext, started.secret)
    assert.equal(stored.status, 'pending')
    assert.equal(running.database.prepare('SELECT COUNT(*) AS count FROM sessions').get().count, 0)

    const verified = await (await request(running, '/api/auth/mfa/enroll/verify', {
      method: 'POST', body: JSON.stringify({ challengeToken: login.body.challengeToken, factorId: started.factorId, code: totpCode(started.secret) }),
    })).json()
    assert.equal(verified.recoveryCodes.length, 10)
    assert.equal(running.database.prepare('SELECT COUNT(*) AS count FROM sessions').get().count, 0)

    const ack = await request(running, '/api/auth/mfa/enroll/acknowledge', {
      method: 'POST', body: JSON.stringify({ challengeToken: login.body.challengeToken, factorId: started.factorId, acknowledgementToken: verified.acknowledgementToken }),
    })
    assert.equal(ack.status, 200)
    const assurance = running.database.prepare('SELECT mfa_verified_at,step_up_at FROM sessions').get()
    assert.ok(assurance.mfa_verified_at)
    assert.ok(assurance.step_up_at)
  } finally { await stop(running) }
})

test('TOTP counters cannot be replayed and recovery codes are one-use', async () => {
  const running = await start()
  try {
    const enrolled = await enroll(running)
    const login = await passwordLogin(running)
    assert.equal(login.body.authState, 'mfa_required')
    const replay = await request(running, '/api/auth/mfa/challenge', {
      method: 'POST', body: JSON.stringify({ challengeToken: login.body.challengeToken, code: totpCode(enrolled.started.secret) }),
    })
    assert.equal(replay.status, 400)
    const recoveryCode = enrolled.verified.recoveryCodes[0]
    const recovered = await request(running, '/api/auth/mfa/challenge', {
      method: 'POST', body: JSON.stringify({ challengeToken: login.body.challengeToken, recoveryCode }),
    })
    assert.equal(recovered.status, 200)

    const another = await passwordLogin(running)
    const reused = await request(running, '/api/auth/mfa/challenge', {
      method: 'POST', body: JSON.stringify({ challengeToken: another.body.challengeToken, recoveryCode }),
    })
    assert.equal(reused.status, 400)
  } finally { await stop(running) }
})

test('MFA proof consumption rolls back if the assurance session transition fails', async () => {
  const running = await start()
  try {
    const enrolled = await enroll(running)
    const login = await passwordLogin(running)
    const recoveryCode = enrolled.verified.recoveryCodes[0]
    running.database.exec(`
      CREATE TRIGGER fail_mfa_session BEFORE INSERT ON sessions
      WHEN NEW.mfa_verified_at IS NOT NULL
      BEGIN SELECT RAISE(ABORT, 'injected session failure'); END;
    `)
    const failed = await request(running, '/api/auth/mfa/challenge', {
      method: 'POST', body: JSON.stringify({ challengeToken: login.body.challengeToken, recoveryCode }),
    })
    assert.equal(failed.status, 500)
    assert.equal(running.database.prepare('SELECT used_at FROM mfa_recovery_codes WHERE code_hash IS NOT NULL ORDER BY id LIMIT 1').get().used_at, null)
    assert.equal(running.database.prepare('SELECT consumed_at FROM auth_challenges WHERE token_hash=?').get(createHashForTest(login.body.challengeToken)).consumed_at, null)

    running.database.exec('DROP TRIGGER fail_mfa_session')
    const retried = await request(running, '/api/auth/mfa/challenge', {
      method: 'POST', body: JSON.stringify({ challengeToken: login.body.challengeToken, recoveryCode }),
    })
    assert.equal(retried.status, 200)
  } finally { await stop(running) }
})

test('concurrent recovery-code challenges allow exactly one assurance transition', async () => {
  const running = await start()
  try {
    const enrolled = await enroll(running)
    const [first, second] = await Promise.all([passwordLogin(running), passwordLogin(running)])
    const recoveryCode = enrolled.verified.recoveryCodes[0]
    const responses = await Promise.all([first, second].map((login) => request(running, '/api/auth/mfa/challenge', {
      method: 'POST', body: JSON.stringify({ challengeToken: login.body.challengeToken, recoveryCode }),
    })))
    assert.deepEqual(responses.map((response) => response.status).sort(), [200, 400])
  } finally { await stop(running) }
})

test('sensitive portable export requires recent step-up and excludes credentials and private contact fields', async () => {
  const running = await start()
  try {
    const enrolled = await enroll(running)
    running.database.prepare(`INSERT INTO families (code,name,head_name,phone,address,active,contribution_frequency,contribution_amount,due_day,start_date,notes,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run('PRIVATE-CODE', 'PRIVATE-FAMILY-NAME', 'PRIVATE-HEAD-NAME', 'PRIVATE-PHONE', 'PRIVATE-ADDRESS', 1, 'monthly', 100, 1, '2026-01-01', 'PRIVATE-NOTE', new Date().toISOString())
    running.database.prepare(`INSERT INTO family_members (family_id,name,relationship,phone,active,notes,created_at) VALUES (?,?,?,?,?,?,?)`)
      .run(1, 'PRIVATE-MEMBER-NAME', 'child', 'PRIVATE-MEMBER-PHONE', 1, 'PRIVATE-MEMBER-NOTE', new Date().toISOString())
    running.database.prepare(`INSERT INTO transactions (id,date,type,category,description,party,amount,visibility,source_type,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .run('private-transaction-id', '2026-01-01', 'in', 'Donation', 'PRIVATE-DESCRIPTION', 'PRIVATE-PARTY', 100, 'private', 'manual', new Date().toISOString())
    running.database.prepare("UPDATE sessions SET step_up_at='2000-01-01T00:00:00.000Z'").run()
    const denied = await request(running, '/api/admin/backup', { headers: { cookie: enrolled.cookie } })
    assert.equal(denied.status, 403)
    assert.equal((await denied.json()).code, 'STEP_UP_REQUIRED')

    const stepped = await request(running, '/api/auth/step-up', {
      method: 'POST',
      headers: { cookie: enrolled.cookie, 'x-client-auth-version': '2', 'x-csrf-token': enrolled.ack.csrfToken },
      body: JSON.stringify({ password: PASSWORD, recoveryCode: enrolled.verified.recoveryCodes[1] }),
    })
    assert.equal(stepped.status, 200)
    const steppedBody = await stepped.json()
    const exportResponse = await request(running, '/api/admin/backup', { headers: { cookie: cookieFrom(stepped) } })
    assert.equal(exportResponse.status, 200)
    const portable = await exportResponse.json()
    assert.equal(portable.format, 'annur-portable-export/v1')
    const serialized = JSON.stringify(portable)
    for (const forbidden of [
      'password_hash', 'secret_ciphertext', 'PRIVATE-CODE', 'PRIVATE-FAMILY-NAME', 'PRIVATE-HEAD-NAME',
      'PRIVATE-PHONE', 'PRIVATE-ADDRESS', 'PRIVATE-NOTE', 'PRIVATE-MEMBER-NAME', 'PRIVATE-MEMBER-PHONE',
      'PRIVATE-MEMBER-NOTE', 'PRIVATE-DESCRIPTION', 'PRIVATE-PARTY', 'private-transaction-id', 'audit_logs', 'sessions',
    ]) {
      assert.equal(serialized.includes(forbidden), false, forbidden)
    }
    assert.ok(steppedBody.csrfToken)
  } finally { await stop(running) }
})

function createHashForTest(value) {
  return createHash('sha256').update(value).digest('hex')
}

test('required mode remains in grace until two active administrators acknowledge recovery codes', async () => {
  const running = await start('required')
  try {
    const enrolled = await enroll(running)
    const status = await request(running, '/api/auth/mfa/status', { headers: { cookie: enrolled.cookie } })
    const body = await status.json()
    assert.equal(body.rollout.requestedMode, 'required')
    assert.equal(body.rollout.effectiveMode, 'grace')
    assert.equal(body.rollout.readyAdmins, 1)
    assert.equal(body.rollout.minimumReadyAdmins, 2)

    const secondAdmin = running.database.prepare('INSERT INTO users (username,password_hash,role,active,created_at) VALUES (?,?,?,?,?)')
      .run('second-admin', bcrypt.hashSync(PASSWORD, 10), 'admin', 1, new Date().toISOString()).lastInsertRowid
    running.database.prepare(`
      INSERT INTO mfa_factors
        (id,user_id,status,key_version,secret_ciphertext,secret_iv,secret_tag,created_at,verified_at,recovery_acknowledged_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)
    `).run('second-factor', secondAdmin, 'verified', 'test-v1', 'encrypted', 'iv', 'tag', new Date().toISOString(), new Date().toISOString(), new Date().toISOString())
    const required = await (await request(running, '/api/auth/mfa/status', { headers: { cookie: enrolled.cookie } })).json()
    assert.equal(required.rollout.effectiveMode, 'required')

    const reset = await request(running, `/api/admin/users/${secondAdmin}/mfa/reset`, {
      method: 'POST',
      headers: { cookie: enrolled.cookie, 'x-client-auth-version': '2', 'x-csrf-token': enrolled.ack.csrfToken },
      body: JSON.stringify({}),
    })
    assert.equal(reset.status, 409)
    assert.equal((await reset.json()).code, 'MFA_ANTI_LOCKOUT')
  } finally { await stop(running) }
})
