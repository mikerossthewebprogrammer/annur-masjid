import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { createBackupAlerts } from '../backup/alerts.js'
import { createRuntimeAlerts } from '../backup/runtime-alerts.js'
import { createDatabase } from '../db.js'
import { createApp } from '../index.js'
import { staticCacheHeaders } from '../security/http.js'

const ORIGIN = 'https://masjid.example'
const __dirname = dirname(fileURLToPath(import.meta.url))

async function start(env = {}, options = {}) {
  const database = createDatabase(':memory:', { seed: false })
  const app = createApp(database, {
    env: {
      NODE_ENV: 'production', APP_ORIGIN: ORIGIN,
      SESSION_CSRF_SECRET: 'test-only-csrf-secret-with-at-least-32-bytes',
      AUTH_ACCEPT_LEGACY_BEARER: 'false',
      ...env,
    },
    ...options,
  })
  const server = app.listen(0)
  await once(server, 'listening')
  return { database, server, baseUrl: `http://127.0.0.1:${server.address().port}` }
}

async function stop(running) {
  running.server.close()
  await once(running.server, 'close')
  running.database.close()
}

test('Helmet protections, CSP rollout modes, HSTS, and proxy HTTPS are intentional', async () => {
  const development = await start({ NODE_ENV: 'development', CSP_MODE: 'off' })
  try {
    const response = await fetch(`${development.baseUrl}/api/prayer-times`)
    assert.equal(response.headers.get('x-powered-by'), null)
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(response.headers.get('x-frame-options'), 'DENY')
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer')
    assert.equal(response.headers.get('strict-transport-security'), null)
    assert.equal(response.headers.get('content-security-policy'), null)
  } finally { await stop(development) }

  const production = await start({ CSP_MODE: 'report-only', HTTPS_ENFORCED: 'true', TRUST_PROXY_HOPS: '1' })
  try {
    const insecure = await fetch(`${production.baseUrl}/api/prayer-times`)
    assert.equal(insecure.status, 400)
    assert.equal(insecure.headers.get('strict-transport-security'), null)
    const response = await fetch(`${production.baseUrl}/api/prayer-times`, { headers: { 'x-forwarded-proto': 'https' } })
    assert.equal(response.status, 200)
    assert.match(response.headers.get('strict-transport-security'), /^max-age=31536000/)
    const csp = response.headers.get('content-security-policy-report-only')
    assert.match(csp, /script-src 'self'/)
    assert.match(csp, /object-src 'none'/)
    assert.match(csp, /frame-ancestors 'none'/)
    assert.match(csp, /fonts\.googleapis\.com/)
    assert.match(csp, /fonts\.gstatic\.com/)
    assert.match(csp, /server\.arcgisonline\.com/)
    assert.match(csp, /img-src 'self' data: blob:/)
    assert.match(csp, /upgrade-insecure-requests/)
    assert.equal(response.headers.get('content-security-policy'), null)
  } finally { await stop(production) }

  const enforced = await start({ CSP_MODE: 'enforce' })
  try {
    const response = await fetch(`${enforced.baseUrl}/api/prayer-times`)
    assert.match(response.headers.get('content-security-policy'), /report-uri \/api\/security\/csp-report/)
    assert.doesNotMatch(response.headers.get('content-security-policy'), /upgrade-insecure-requests/)
    assert.equal(response.headers.get('content-security-policy-report-only'), null)
  } finally { await stop(enforced) }
})

test('CORS stays exact and every sensitive response is no-store', async () => {
  const running = await start({ CSP_MODE: 'off' })
  try {
    const allowed = await fetch(`${running.baseUrl}/api/prayer-times`, {
      method: 'OPTIONS', headers: { origin: ORIGIN, 'access-control-request-method': 'GET' },
    })
    assert.equal(allowed.headers.get('access-control-allow-origin'), ORIGIN)
    assert.equal(allowed.headers.get('access-control-allow-credentials'), 'true')
    assert.notEqual(allowed.headers.get('access-control-allow-origin'), '*')
    const denied = await fetch(`${running.baseUrl}/api/prayer-times`, {
      method: 'OPTIONS', headers: { origin: 'https://evil.example', 'access-control-request-method': 'GET' },
    })
    assert.equal(denied.headers.get('access-control-allow-origin'), null)

    for (const path of ['/api/auth/session', '/api/users', '/api/transactions', '/api/families', '/api/audit-logs', '/api/admin/backup']) {
      const response = await fetch(`${running.baseUrl}${path}`)
      assert.equal(response.headers.get('cache-control'), 'no-store', path)
      assert.equal(response.headers.get('pragma'), 'no-cache', path)
    }
    const publicResponse = await fetch(`${running.baseUrl}/api/prayer-times`)
    assert.notEqual(publicResponse.headers.get('cache-control'), 'no-store')
  } finally { await stop(running) }
  assert.throws(
    () => createApp(createDatabase(':memory:', { seed: false }), {
      env: { NODE_ENV: 'production', APP_ORIGIN: '*', SESSION_CSRF_SECRET: 'test-only-csrf-secret-with-at-least-32-bytes' },
    }),
    /Invalid allowed origin/,
  )
})

test('CSP reports are minimized, sent externally, and never stored in SQLite', async () => {
  const events = []
  const running = await start({ CSP_MODE: 'report-only' }, {
    externalAlerts: { async event(type, details) { events.push({ type, details }) } },
  })
  try {
    const before = running.database.prepare('SELECT COUNT(*) AS count FROM audit_logs').get().count
    const response = await fetch(`${running.baseUrl}/api/security/csp-report`, {
      method: 'POST',
      headers: { 'content-type': 'application/csp-report' },
      body: JSON.stringify({ 'csp-report': {
        'effective-directive': 'script-src-elem',
        'blocked-uri': 'https://evil.example/path?token=do-not-leak',
        'document-uri': 'https://masjid.example/private/accounting?id=12',
        'source-file': 'https://evil.example/source.js?secret=value',
      } }),
    })
    assert.equal(response.status, 204)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.equal(running.database.prepare('SELECT COUNT(*) AS count FROM audit_logs').get().count, before)
    assert.equal(events[0].type, 'security.csp_violation')
    assert.deepEqual(events[0].details.csp, {
      directive: 'script-src-elem', blockedSource: 'https://evil.example',
      documentOrigin: 'https://masjid.example', disposition: 'report',
    })
    assert.doesNotMatch(JSON.stringify(events), /do-not-leak|private\/accounting|secret=value/)

    for (const documentUri of ['https://evil.example/fake', '']) {
      const discarded = await fetch(`${running.baseUrl}/api/security/csp-report`, {
        method: 'POST', headers: { 'content-type': 'application/csp-report' },
        body: JSON.stringify({ 'csp-report': { 'effective-directive': 'script-src', 'document-uri': documentUri } }),
      })
      assert.equal(discarded.status, 204)
    }
    assert.equal(events.length, 1)
    const wrongType = await fetch(`${running.baseUrl}/api/security/csp-report`, {
      method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'not a browser report',
    })
    assert.equal(wrongType.status, 415)
    const oversized = await fetch(`${running.baseUrl}/api/security/csp-report`, {
      method: 'POST', headers: { 'content-type': 'application/csp-report' },
      body: JSON.stringify({ 'csp-report': { 'document-uri': ORIGIN, sample: 'x'.repeat(40_000) } }),
    })
    assert.equal(oversized.status, 413)
    assert.equal(events.length, 1)
  } finally { await stop(running) }
})

test('CSP report bursts are bounded per IP without persisting report data', async () => {
  const events = []
  const running = await start({ CSP_MODE: 'report-only' }, {
    cspReportRateLimit: { limit: 2, windowMs: 60_000, maxKeys: 10 },
    externalAlerts: { async event(type, details) { events.push({ type, details }) } },
  })
  try {
    const before = running.database.prepare('SELECT COUNT(*) AS count FROM audit_logs').get().count
    const send = () => fetch(`${running.baseUrl}/api/security/csp-report`, {
      method: 'POST', headers: { 'content-type': 'application/csp-report' },
      body: JSON.stringify({ 'csp-report': { 'effective-directive': 'img-src', 'document-uri': `${ORIGIN}/dashboard` } }),
    })
    assert.equal((await send()).status, 204)
    assert.equal((await send()).status, 204)
    const blocked = await send()
    assert.equal(blocked.status, 429)
    assert.equal(blocked.headers.get('cache-control'), 'no-store')
    assert.equal(events.length, 2)
    assert.equal(running.database.prepare('SELECT COUNT(*) AS count FROM audit_logs').get().count, before)
  } finally { await stop(running) }
})

test('SNS and webhook publishing are independent and payloads are allowlisted', async () => {
  const commands = []
  const alerts = createBackupAlerts({
    environment: 'production',
    snsTopicArn: 'arn:aws:sns:us-east-1:123456789012:events',
    snsClient: { async send(command) { commands.push(command); return { MessageId: 'message-1' } } },
    webhookUrl: 'https://alerts.example/events',
    fetch: async () => ({ ok: false, status: 503 }),
  })
  await assert.rejects(
    alerts.event('security.csp_violation', {
      csp: { directive: 'script-src-elem', blockedSource: 'https://evil.example', documentOrigin: 'https://masjid.example', disposition: 'report' },
      unexpected: 'secret-value',
    }),
    /external alert deliveries failed/,
  )
  assert.equal(commands.length, 1)
  assert.equal(commands[0].constructor.name, 'PublishCommand')
  const payload = JSON.parse(commands[0].input.Message)
  assert.equal(payload.type, 'security.csp_violation')
  assert.equal(payload.csp.blockedSource, 'https://evil.example')
  assert.equal(payload.unexpected, undefined)
  assert.doesNotMatch(commands[0].input.Message, /secret-value/)
})

test('dedicated ALERT credentials wire SNS events and CloudWatch metrics', async () => {
  const snsCommands = []
  const metricCommands = []
  const alerts = createRuntimeAlerts({
    ALERT_AWS_ACCESS_KEY_ID: 'alert-only-access',
    ALERT_AWS_SECRET_ACCESS_KEY: 'alert-only-secret',
    BACKUP_ALERT_SNS_TOPIC_ARN: 'arn:aws:sns:us-east-1:123456789012:events',
    BACKUP_CLOUDWATCH_NAMESPACE: 'AnnurMasjid/Backups',
    RAILWAY_ENVIRONMENT_NAME: 'production',
  }, {
    snsClient: { async send(command) { snsCommands.push(command) } },
    cloudWatchClient: { async send(command) { metricCommands.push(command) } },
  })
  await alerts.event('backup.failed', { error: new Error('upload failed token=super-secret https://private.example/path') })
  await alerts.snapshotAge(120, [{ Name: 'Environment', Value: 'production' }])
  assert.equal(snsCommands[0].constructor.name, 'PublishCommand')
  assert.equal(metricCommands[0].constructor.name, 'PutMetricDataCommand')
  const message = snsCommands[0].input.Message
  assert.match(message, /token=\[redacted\]/)
  assert.match(message, /\[url\]/)
  assert.doesNotMatch(message, /super-secret|private\.example/)
  assert.throws(
    () => createRuntimeAlerts({
      AWS_ACCESS_KEY_ID: 'global', AWS_SECRET_ACCESS_KEY: 'global-secret',
      BACKUP_ALERT_SNS_TOPIC_ARN: 'arn:aws:sns:us-east-1:123456789012:events',
    }),
    /ALERT dedicated AWS credentials are required/,
  )
})

test('static and PWA cache rules distinguish mutable shell files and never cache APIs', () => {
  const header = (path) => {
    const values = new Map()
    staticCacheHeaders({ setHeader(name, value) { values.set(name.toLowerCase(), value) } }, path)
    return values.get('cache-control')
  }
  assert.equal(header('/app/dist/sw.js'), 'no-cache, no-store, must-revalidate')
  assert.equal(header('/app/dist/manifest.webmanifest'), 'public, max-age=0, must-revalidate')
  assert.equal(header('/app/dist/index.html'), 'no-cache, must-revalidate')
  assert.equal(header('/app/dist/assets/index-AbCd1234.js'), 'public, max-age=31536000, immutable')
  assert.equal(header('/app/dist/fonts/local.woff2'), 'public, max-age=604800')

  const vite = readFileSync(join(__dirname, '..', '..', 'vite.config.ts'), 'utf8')
  assert.match(vite, /globIgnores: \['\*\*\/api\/\*\*'\]/)
  assert.match(vite, /handler: 'NetworkOnly'/)
  assert.match(vite, /navigateFallbackDenylist: \[\/\^\\\/api/)
  assert.ok(vite.indexOf("handler: 'NetworkOnly'") < vite.indexOf("cacheName: 'google-fonts'"))
})
