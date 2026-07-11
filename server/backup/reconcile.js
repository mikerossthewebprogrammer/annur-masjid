import { randomUUID } from 'node:crypto'

import { canonicalJson } from './manifest.js'

function invariant(condition, message) {
  if (!condition) throw new Error(`Restore reconciliation failed: ${message}`)
}

function normalizedReport(report) {
  invariant(report && report.formatVersion === 1, 'validation report format is unsupported')
  invariant(report.integrity === 'ok', 'source integrity result is not ok')
  invariant(report.foreignKeyViolations === 0, 'source report contains foreign-key violations')
  invariant(Number.isSafeInteger(report.schemaVersion) && report.schemaVersion > 0, 'schema version is invalid')
  invariant(report.counts && typeof report.counts === 'object' && !Array.isArray(report.counts), 'table counts are missing')
  invariant(report.accounting && typeof report.accounting === 'object', 'accounting totals are missing')
  for (const [table, count] of Object.entries(report.counts)) {
    invariant(/^[a-z_]+$/.test(table) && Number.isSafeInteger(count) && count >= 0, `invalid count for ${table}`)
  }
  for (const key of ['income', 'expense', 'balance']) {
    invariant(Number.isSafeInteger(report.accounting[key]), `invalid accounting ${key}`)
  }
  invariant(
    report.accounting.income - report.accounting.expense === report.accounting.balance,
    'source accounting balance does not reconcile',
  )
  return {
    formatVersion: report.formatVersion,
    integrity: report.integrity,
    foreignKeyViolations: report.foreignKeyViolations,
    schemaVersion: report.schemaVersion,
    counts: report.counts,
    accounting: report.accounting,
  }
}

export function reconcileValidationReports(actual, source) {
  const expected = normalizedReport(source)
  const observed = normalizedReport(actual)
  invariant(observed.schemaVersion === expected.schemaVersion, 'schema version differs from source report')
  invariant(canonicalJson(observed.counts) === canonicalJson(expected.counts), 'critical table counts differ from source report')
  invariant(canonicalJson(observed.accounting) === canonicalJson(expected.accounting), 'accounting totals differ from source report')
  return { source: expected, actual: observed }
}

function tableExists(database, table) {
  return !!database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)
}

const EPHEMERAL_SECURITY_TABLES = [
  'step_up_challenges',
  'mfa_challenges',
  'auth_challenges',
  'auth_sessions',
  'sessions',
]

export function sanitizeRestoredDatabaseForCutover(database, options = {}) {
  if (database.readonly) throw new Error('Cutover sanitation requires a writable disposable database copy')
  const now = new Date(options.now ?? Date.now()).toISOString()
  const epoch = randomUUID()

  return database.transaction(() => {
    const cleared = {}
    for (const table of EPHEMERAL_SECURITY_TABLES) {
      if (!tableExists(database, table)) continue
      cleared[table] = database.prepare(`DELETE FROM ${table}`).run().changes
    }

    let interruptedBackupRuns = 0
    if (tableExists(database, 'backup_runs')) {
      interruptedBackupRuns = database.prepare(`
        UPDATE backup_runs
        SET stage='failed', lease_expires_at=?, updated_at=?, error_code='restore_cutover_interrupted'
        WHERE stage NOT IN ('committed','failed')
      `).run(now, now).changes
    }

    const epochValue = canonicalJson({ value: epoch, advancedAt: now, reason: 'restore-cutover' })
    database.prepare(`
      INSERT INTO settings (key,value) VALUES ('global_auth_epoch',?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value
    `).run(epochValue)

    if (tableExists(database, 'audit_logs')) {
      database.prepare(`
        INSERT INTO audit_logs (actor_id,action,entity_type,entity_id,details,created_at)
        VALUES (NULL,'restore.cutover_sanitized','system','global_auth_epoch',?,?)
      `).run(canonicalJson({ cleared, interruptedBackupRuns }), now)
    }

    return { epoch, advancedAt: now, cleared, interruptedBackupRuns }
  })()
}
