import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn, spawnSync } from 'node:child_process'
import test from 'node:test'

import { createLitestreamHealthTracker, parseLitestreamMetrics, startLitestreamMonitor } from '../litestream/status.js'
import { validateIsolatedLitestreamRestore } from '../cli/validate-litestream-restore.js'
import { purposeCredentials } from '../security/aws-credentials.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

function text(path) {
  return readFileSync(join(root, path), 'utf8')
}

function smokeEnvironment({ migrationExit = 0, holdSeconds = 0 } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'masjid-litestream-smoke-'))
  const log = join(directory, 'calls.log')
  const config = join(directory, 'litestream.yml')
  writeFileSync(config, 'dbs: []\n')
  writeFileSync(join(directory, 'node'), `#!/bin/sh\necho "node:$*" >> "${log}"\nexit 0\n`)
  writeFileSync(join(directory, 'npm'), `#!/bin/sh\necho "npm:$*" >> "${log}"\nexit ${migrationExit}\n`)
  writeFileSync(join(directory, 'litestream'), `#!/bin/sh\necho "litestream:$*" >> "${log}"\nsleep ${holdSeconds}\nexit 0\n`)
  writeFileSync(join(directory, 'flock'), '#!/bin/sh\nmkdir "${DB_PATH}.test-flock" 2>/dev/null\n')
  chmodSync(join(directory, 'node'), 0o755)
  chmodSync(join(directory, 'npm'), 0o755)
  chmodSync(join(directory, 'litestream'), 0o755)
  chmodSync(join(directory, 'flock'), 0o755)
  return {
    directory,
    log,
    env: {
      ...process.env,
      PATH: `${directory}:${process.env.PATH}`,
      NODE_ENV: 'production',
      LITESTREAM_CONFIG: config,
      LITESTREAM_REPLICA_URL: 's3://test-bucket/annur/data.sqlite',
      LITESTREAM_AWS_ACCESS_KEY_ID: 'fixture-access-key',
      LITESTREAM_AWS_SECRET_ACCESS_KEY: 'fixture-secret-key',
      DB_PATH: join(directory, 'data.sqlite'),
    },
  }
}

test('Litestream 0.5.14 is pinned with singular safe replication settings', () => {
  const config = text('config/litestream.yml')
  const dockerfile = text('Dockerfile')
  const railway = JSON.parse(text('railway.json'))
  const dockerignore = text('.dockerignore')
  const application = text('server/index.js')
  assert.match(dockerfile, /litestream\/litestream:0\.5\.14-scratch/)
  assert.match(dockerfile, /node:22\.17\.0-bookworm-slim/)
  assert.doesNotMatch(dockerfile, /:latest/)
  assert.match(config, /^retention:\n  enabled: false$/m)
  assert.match(config, /^validation:\n  interval: 5m$/m)
  assert.match(config, /^    replica:$/m)
  assert.doesNotMatch(config, /^    replicas:$/m)
  assert.match(config, /sync-interval: 5s/)
  assert.match(config, /auto-recover: false/)
  assert.match(config, /access-key-id: \$\{LITESTREAM_AWS_ACCESS_KEY_ID\}/)
  assert.match(config, /secret-access-key: \$\{LITESTREAM_AWS_SECRET_ACCESS_KEY\}/)
  assert.doesNotMatch(config, /\$\{AWS_(?:ACCESS_KEY_ID|SECRET_ACCESS_KEY)\}/)
  assert.match(config, /busy-timeout: 5s/)
  assert.match(config, /addr: "127\.0\.0\.1:9090"/)
  assert.equal(railway.build.builder, 'DOCKERFILE')
  assert.equal(railway.deploy.startCommand, '/app/scripts/container-entrypoint.sh')
  assert.match(dockerignore, /server\/data\.sqlite/)
  assert.match(application, /startLitestreamMonitor/)
})

test('AWS credential purposes cannot silently fall back to global or another role', () => {
  assert.throws(
    () => purposeCredentials({ AWS_ACCESS_KEY_ID: 'global', AWS_SECRET_ACCESS_KEY: 'global-secret' }, 'BACKUP'),
    /BACKUP dedicated AWS credentials are required/,
  )
  assert.deepEqual(
    purposeCredentials({ BACKUP_AWS_ACCESS_KEY_ID: 'backup', BACKUP_AWS_SECRET_ACCESS_KEY: 'backup-secret' }, 'BACKUP'),
    { accessKeyId: 'backup', secretAccessKey: 'backup-secret' },
  )
})

test('container migrates exactly once before Litestream opens the database and supervises the app', () => {
  const fixture = smokeEnvironment()
  const result = spawnSync('sh', [join(root, 'scripts/container-entrypoint.sh')], {
    cwd: root,
    env: fixture.env,
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(readFileSync(fixture.log, 'utf8').trim().split('\n'), [
    'node:server/cli/production-preflight.js',
    'npm:--prefix server run migrate',
    `litestream:replicate -config ${fixture.env.LITESTREAM_CONFIG} -exec node server/index.js`,
  ])
})

test('migration failure prevents Litestream from starting', () => {
  const fixture = smokeEnvironment({ migrationExit: 19 })
  const result = spawnSync('sh', [join(root, 'scripts/container-entrypoint.sh')], {
    cwd: root,
    env: fixture.env,
    encoding: 'utf8',
  })
  assert.equal(result.status, 19)
  assert.deepEqual(readFileSync(fixture.log, 'utf8').trim().split('\n'), [
    'node:server/cli/production-preflight.js',
    'npm:--prefix server run migrate',
  ])
})

test('a second app and Litestream owner is rejected during an overlapping deploy', async () => {
  const fixture = smokeEnvironment({ holdSeconds: 2 })
  const first = spawn('sh', [join(root, 'scripts/container-entrypoint.sh')], {
    cwd: root,
    env: fixture.env,
    encoding: 'utf8',
  })
  const guard = `${fixture.env.DB_PATH}.test-flock`
  const deadline = Date.now() + 5000
  while (!existsSync(guard) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  assert.equal(existsSync(guard), true, 'first owner did not acquire the fixture lock')
  const second = spawnSync('sh', [join(root, 'scripts/container-entrypoint.sh')], {
    cwd: root,
    env: fixture.env,
    encoding: 'utf8',
  })
  first.kill('SIGTERM')
  assert.equal(second.status, 75)
  assert.match(second.stderr, /another app and Litestream pair owns the database/)
})

test('missing replication configuration fails visibly before migration', () => {
  const fixture = smokeEnvironment()
  delete fixture.env.LITESTREAM_REPLICA_URL
  const result = spawnSync('sh', [join(root, 'scripts/container-entrypoint.sh')], {
    cwd: root,
    env: fixture.env,
    encoding: 'utf8',
  })
  assert.equal(result.status, 64)
  assert.match(result.stderr, /LITESTREAM_REPLICA_URL is required/)
})

test('Litestream validation refuses the production volume path', () => {
  assert.throws(
    () => validateIsolatedLitestreamRestore('/data/restored.sqlite', { DB_PATH: '/data/data.sqlite' }),
    /outside \/data/,
  )
})

test('supported metrics keep an idle database healthy and detect pending writes and errors', () => {
  const tracker = createLitestreamHealthTracker({ maxLagSeconds: 300 })
  const brandNew = createLitestreamHealthTracker({ maxLagSeconds: 300 })
  brandNew.observe({ txid: 0, syncCount: 0, errorCount: 0, walBytes: 0 }, '2026-07-11T10:00:00Z')
  assert.equal(brandNew.observe({ txid: 0, syncCount: 0, errorCount: 0, walBytes: 0 }, '2026-07-11T11:00:00Z').status, 'healthy')
  assert.equal(tracker.observe({ txid: 1, syncCount: 1, errorCount: 0, walBytes: 0 }, '2026-07-11T12:00:00Z').status, 'healthy')
  const idle = tracker.observe({ txid: 1, syncCount: 1, errorCount: 0, walBytes: 0 }, '2026-07-11T13:00:00Z')
  assert.equal(idle.status, 'healthy')
  assert.equal(idle.pendingSyncSeconds, 0)
  tracker.observe({ txid: 2, syncCount: 1, errorCount: 0, walBytes: 4096 }, '2026-07-11T13:00:01Z')
  const stale = tracker.observe({ txid: 2, syncCount: 1, errorCount: 0, walBytes: 4096 }, '2026-07-11T13:05:02Z')
  assert.equal(stale.status, 'stale')
  assert.equal(stale.pendingSyncSeconds, 301)
  assert.equal(tracker.observe({ txid: 2, syncCount: 2, errorCount: 0, walBytes: 0 }, '2026-07-11T13:05:03Z').status, 'healthy')
  assert.equal(tracker.observe({ txid: 2, syncCount: 2, errorCount: 1, walBytes: 0 }, '2026-07-11T13:05:04Z').status, 'error')
  assert.equal(tracker.observe({ txid: 2, syncCount: 2, errorCount: 1, walBytes: 0 }, '2026-07-11T13:05:05Z').status, 'error')
  assert.equal(tracker.observe({ txid: 2, syncCount: 3, errorCount: 1, walBytes: 0 }, '2026-07-11T13:05:06Z').status, 'healthy')
})

test('scheduled loopback metrics monitoring emits only sanitized status', async () => {
  const calls = []
  const databasePath = '/private/data/accounting.sqlite'
  const metrics = `
litestream_txid{db="${databasePath}"} 42
litestream_sync_count{db="${databasePath}"} 7
litestream_sync_error_count{db="${databasePath}"} 0
litestream_checkpoint_error_count{db="${databasePath}",mode="passive"} 0
litestream_compaction_verify_error_count{db="${databasePath}"} 0
litestream_wal_size{db="${databasePath}"} 8192
`
  assert.equal(parseLitestreamMetrics(metrics, databasePath).txid, 42)
  const alerts = {
    async litestreamLag(value) { calls.push(['metric', value]) },
    async event(type, details) { calls.push(['event', type, details]) },
  }
  const monitor = startLitestreamMonitor({
    databasePath,
    metricsUrl: 'http://127.0.0.1:9090/metrics',
    fetch: async () => ({ ok: true, text: async () => metrics }),
    immediate: false,
    alerts,
  })
  const healthy = await monitor.poll()
  monitor.stop()
  assert.equal(healthy.status, 'healthy')
  assert.equal(healthy.syncCount, 7)
  assert.doesNotMatch(JSON.stringify(calls), /private\/data|accounting\.sqlite/)
})
