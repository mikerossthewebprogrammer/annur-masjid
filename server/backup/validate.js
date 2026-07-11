import { CURRENT_SCHEMA_VERSION } from '../database/migrate.js'
import { schemaVersion } from '../database/validate.js'

function invariant(condition, message) {
  if (!condition) throw new Error(`Backup validation failed: ${message}`)
}

export function validateBackupDatabase(database) {
  const integrityRows = database.pragma('integrity_check')
  invariant(integrityRows.length === 1 && integrityRows[0].integrity_check === 'ok', 'integrity check is not ok')

  const foreignKeys = database.pragma('foreign_key_check')
  invariant(foreignKeys.length === 0, `foreign key check returned ${foreignKeys.length} row(s)`)

  const version = schemaVersion(database)
  invariant(version === CURRENT_SCHEMA_VERSION, `schema version ${version} does not match ${CURRENT_SCHEMA_VERSION}`)

  for (const key of ['prayer_times', 'finance_settings']) {
    const row = database.prepare('SELECT value FROM settings WHERE key=?').get(key)
    if (row) {
      try {
        JSON.parse(row.value)
      } catch {
        throw new Error(`Backup validation failed: settings JSON is invalid for ${key}`)
      }
    }
  }

  const badAllocation = database.prepare(`
    SELECT p.id, p.amount, COALESCE(SUM(a.amount),0) AS allocated
    FROM contribution_payments p LEFT JOIN payment_allocations a ON a.payment_id=p.id
    GROUP BY p.id HAVING allocated != p.amount LIMIT 1
  `).get()
  invariant(!badAllocation, `allocation total differs from payment ${badAllocation?.id}`)

  const ledgerMismatch = database.prepare(`
    SELECT p.id FROM contribution_payments p
    LEFT JOIN transactions t ON t.id=p.ledger_transaction_id AND t.payment_id=p.id
    WHERE t.id IS NULL OR t.amount != p.amount OR t.date != p.payment_date OR t.type != 'in'
      OR t.family_id != p.family_id OR COALESCE(t.voided_at,'') != COALESCE(p.voided_at,'')
    LIMIT 1
  `).get()
  invariant(!ledgerMismatch, `payment-ledger mismatch for ${ledgerMismatch?.id}`)

  const dangling = database.prepare(`
    SELECT 'transaction-family' AS kind, t.id AS id FROM transactions t
      LEFT JOIN families f ON f.id=t.family_id WHERE t.family_id IS NOT NULL AND f.id IS NULL
    UNION ALL
    SELECT 'payment-user', p.id FROM contribution_payments p
      LEFT JOIN users u ON u.id=p.received_by WHERE u.id IS NULL
    UNION ALL
    SELECT 'reminder-user', CAST(r.id AS TEXT) FROM reminders r
      LEFT JOIN users u ON u.id=r.created_by WHERE u.id IS NULL
    UNION ALL
    SELECT 'audit-user', CAST(a.id AS TEXT) FROM audit_logs a
      LEFT JOIN users u ON u.id=a.actor_id WHERE a.actor_id IS NOT NULL AND u.id IS NULL
    LIMIT 1
  `).get()
  invariant(!dangling, `invalid reference ${dangling?.kind}:${dangling?.id}`)

  const totals = database.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN voided_at IS NULL AND type='in' THEN amount ELSE 0 END),0) AS income,
      COALESCE(SUM(CASE WHEN voided_at IS NULL AND type='out' THEN amount ELSE 0 END),0) AS expense
    FROM transactions
  `).get()

  const counts = Object.fromEntries(
    ['users', 'transactions', 'families', 'contribution_payments', 'audit_logs']
      .map((table) => [table, database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count]),
  )

  return {
    formatVersion: 1,
    integrity: 'ok',
    foreignKeyViolations: 0,
    schemaVersion: version,
    counts,
    accounting: { income: totals.income, expense: totals.expense, balance: totals.income - totals.expense },
    validatedAt: new Date().toISOString(),
  }
}
