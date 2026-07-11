import { randomUUID } from 'node:crypto'

const TERMINAL_STAGES = new Set(['committed', 'failed'])
const STAGES = ['leased', 'snapshot-created', 'validated', 'encrypted', 'uploaded', 'committed', 'failed']

const iso = (value) => (value instanceof Date ? value : new Date(value)).toISOString()
const dayOf = (value) => iso(value).slice(0, 10)

export function acquireBackupLease(database, options) {
  const now = options.now ?? new Date()
  const nowIso = iso(now)
  const backupDay = options.backupDay ?? dayOf(now)
  const leaseExpiresAt = new Date(new Date(now).getTime() + (options.leaseMs ?? 15 * 60_000)).toISOString()

  return database.transaction(() => {
    const active = database.prepare(`
      SELECT run_id FROM backup_runs
      WHERE stage NOT IN ('committed','failed') AND lease_expires_at > ?
      ORDER BY fence_token DESC LIMIT 1
    `).get(nowIso)
    if (active) return { acquired: false, activeRunId: active.run_id, backupDay }

    const fenceToken = database.prepare('SELECT COALESCE(MAX(fence_token), 0) + 1 AS token FROM backup_runs').get().token
    const lease = {
      acquired: true,
      runId: options.runId ?? randomUUID(),
      backupDay,
      ownerId: options.ownerId,
      fenceToken,
      leaseExpiresAt,
    }
    database.prepare(`
      INSERT INTO backup_runs
        (run_id,backup_day,owner_id,fence_token,stage,lease_expires_at,started_at,updated_at)
      VALUES (?,?,?,?, 'leased', ?,?,?)
    `).run(lease.runId, backupDay, lease.ownerId, fenceToken, leaseExpiresAt, nowIso, nowIso)
    return lease
  })()
}

export function transitionBackupRun(database, lease, nextStage, now = new Date(), details = {}) {
  if (!STAGES.includes(nextStage)) throw new Error(`invalid backup stage: ${nextStage}`)
  const nowIso = iso(now)
  const committedAt = nextStage === 'committed' ? nowIso : null
  const result = database.prepare(`
    UPDATE backup_runs
    SET stage=?, updated_at=?, committed_at=COALESCE(?, committed_at),
        artifact_prefix=COALESCE(?, artifact_prefix), error_code=COALESCE(?, error_code)
    WHERE run_id=? AND owner_id=? AND fence_token=?
      AND lease_expires_at > ? AND stage NOT IN ('committed','failed')
  `).run(
    nextStage,
    nowIso,
    committedAt,
    details.artifactPrefix ?? null,
    details.errorCode ?? null,
    lease.runId,
    lease.ownerId,
    lease.fenceToken,
    nowIso,
  )
  if (result.changes !== 1) throw new Error('lost backup lease; refusing stale transition')
  return { ...lease, stage: nextStage }
}

export function renewBackupLease(database, lease, now = new Date(), leaseMs = 15 * 60_000) {
  const nowIso = iso(now)
  const expires = new Date(new Date(now).getTime() + leaseMs).toISOString()
  const result = database.prepare(`
    UPDATE backup_runs SET lease_expires_at=?, updated_at=?
    WHERE run_id=? AND owner_id=? AND fence_token=? AND lease_expires_at > ?
      AND stage NOT IN ('committed','failed')
  `).run(expires, nowIso, lease.runId, lease.ownerId, lease.fenceToken, nowIso)
  if (result.changes !== 1) throw new Error('lost backup lease; refusing renewal')
  lease.leaseExpiresAt = expires
  return lease
}

export function latestCommittedBackup(database) {
  return database.prepare("SELECT * FROM backup_runs WHERE stage='committed' ORDER BY committed_at DESC LIMIT 1").get() ?? null
}

export function createBackupScheduler(options) {
  let timer = null
  let running = false
  const now = options.now ?? (() => new Date())

  async function runDueBackup() {
    if (running) return { status: 'busy' }
    const current = now()
    const backupDay = dayOf(current)
    const committed = options.database.prepare(
      "SELECT 1 FROM backup_runs WHERE backup_day=? AND stage='committed' LIMIT 1",
    ).get(backupDay)
    if (committed) return { status: 'current' }

    const lease = acquireBackupLease(options.database, {
      ownerId: options.ownerId,
      backupDay,
      now: current,
      leaseMs: options.leaseMs,
    })
    if (!lease.acquired) return { status: 'leased' }
    running = true
    try {
      await options.runBackup(lease)
      return { status: 'completed', runId: lease.runId }
    } catch (error) {
      try {
        if (!TERMINAL_STAGES.has(options.database.prepare('SELECT stage FROM backup_runs WHERE run_id=?').get(lease.runId)?.stage)) {
          transitionBackupRun(options.database, lease, 'failed', now(), { errorCode: error.code ?? 'backup_failed' })
        }
      } catch {
        // A newer fenced owner is authoritative.
      }
      throw error
    } finally {
      running = false
    }
  }

  return {
    runDueBackup,
    start() {
      if (timer) return
      void runDueBackup().catch(options.onError ?? (() => {}))
      timer = setInterval(() => void runDueBackup().catch(options.onError ?? (() => {})), options.intervalMs ?? 60 * 60_000)
      timer.unref?.()
    },
    stop() {
      if (timer) clearInterval(timer)
      timer = null
    },
  }
}
