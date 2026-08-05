import { existsSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { pathToFileURL } from 'node:url'

import { openDatabase, resolveDatabasePath } from './open.js'
import { MINIMUM_SQLITE_VERSION, assertRuntimeSqliteVersion } from './validate.js'

export const CURRENT_SCHEMA_VERSION = 10

const now = () => new Date().toISOString()

function hasColumn(database, table, column) {
  return database.prepare(`PRAGMA table_info(${table})`).all().some((item) => item.name === column)
}

function addColumn(database, table, definition) {
  const column = definition.trim().split(/\s+/)[0]
  if (!hasColumn(database, table, column)) database.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`)
}

export const migrations = [
  {
    version: 1,
    name: 'legacy_core_tables',
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT UNIQUE NOT NULL,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'editor',
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS transactions (
          id TEXT PRIMARY KEY,
          date TEXT NOT NULL,
          type TEXT NOT NULL,
          category TEXT NOT NULL,
          description TEXT NOT NULL,
          party TEXT NOT NULL,
          amount INTEGER NOT NULL,
          created_by INTEGER,
          created_at TEXT NOT NULL,
          updated_at TEXT
        );
        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
      `)
    },
  },
  {
    version: 2,
    name: 'family_accounting',
    up(database) {
      addColumn(database, 'transactions', "visibility TEXT NOT NULL DEFAULT 'public'")
      addColumn(database, 'transactions', "source_type TEXT NOT NULL DEFAULT 'manual'")
      addColumn(database, 'transactions', 'family_id INTEGER')
      addColumn(database, 'transactions', 'payment_id TEXT')
      addColumn(database, 'transactions', 'voided_at TEXT')
      addColumn(database, 'transactions', 'voided_by INTEGER')
      addColumn(database, 'transactions', 'void_reason TEXT')
      database.exec(`
        CREATE TABLE IF NOT EXISTS families (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT UNIQUE NOT NULL,
          name TEXT NOT NULL,
          head_name TEXT NOT NULL DEFAULT '',
          phone TEXT NOT NULL DEFAULT '',
          address TEXT NOT NULL DEFAULT '',
          active INTEGER NOT NULL DEFAULT 1,
          contribution_frequency TEXT NOT NULL DEFAULT 'monthly',
          contribution_amount INTEGER NOT NULL,
          due_day INTEGER NOT NULL DEFAULT 1,
          start_date TEXT NOT NULL,
          notes TEXT NOT NULL DEFAULT '',
          created_by INTEGER,
          created_at TEXT NOT NULL,
          updated_at TEXT
        );
        CREATE TABLE IF NOT EXISTS family_members (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          relationship TEXT NOT NULL DEFAULT '',
          phone TEXT NOT NULL DEFAULT '',
          active INTEGER NOT NULL DEFAULT 1,
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT
        );
        CREATE TABLE IF NOT EXISTS contribution_payments (
          id TEXT PRIMARY KEY,
          family_id INTEGER NOT NULL REFERENCES families(id),
          payment_date TEXT NOT NULL,
          amount INTEGER NOT NULL,
          method TEXT NOT NULL DEFAULT 'cash',
          reference TEXT NOT NULL DEFAULT '',
          note TEXT NOT NULL DEFAULT '',
          received_by INTEGER NOT NULL,
          request_key TEXT UNIQUE,
          ledger_transaction_id TEXT UNIQUE,
          created_at TEXT NOT NULL,
          voided_at TEXT,
          voided_by INTEGER,
          void_reason TEXT
        );
        CREATE TABLE IF NOT EXISTS payment_allocations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          payment_id TEXT NOT NULL REFERENCES contribution_payments(id) ON DELETE CASCADE,
          period_key TEXT NOT NULL,
          amount INTEGER NOT NULL,
          UNIQUE(payment_id, period_key)
        );
        CREATE TABLE IF NOT EXISTS reminders (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE,
          channel TEXT NOT NULL DEFAULT 'manual',
          period_key TEXT,
          note TEXT NOT NULL DEFAULT '',
          reminded_at TEXT NOT NULL,
          created_by INTEGER NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS audit_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          actor_id INTEGER,
          action TEXT NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          details TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_transactions_active_date ON transactions(voided_at, date);
        CREATE INDEX IF NOT EXISTS idx_transactions_visibility ON transactions(visibility, voided_at);
        CREATE INDEX IF NOT EXISTS idx_members_family ON family_members(family_id);
        CREATE INDEX IF NOT EXISTS idx_payments_family_date ON contribution_payments(family_id, payment_date);
        CREATE INDEX IF NOT EXISTS idx_allocations_period ON payment_allocations(period_key);
        CREATE INDEX IF NOT EXISTS idx_reminders_family ON reminders(family_id, reminded_at);
        CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
      `)
    },
  },
  {
    version: 3,
    name: 'reminder_period',
    up(database) {
      addColumn(database, 'reminders', 'period_key TEXT')
    },
  },
  {
    version: 4,
    name: 'payment_idempotency',
    up(database) {
      addColumn(database, 'contribution_payments', 'request_key TEXT')
      database.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_request_key ON contribution_payments(request_key) WHERE request_key IS NOT NULL')
    },
  },
  {
    version: 5,
    name: 'login_abuse_controls',
    up(database) {
      addColumn(database, 'users', 'failed_login_attempts INTEGER NOT NULL DEFAULT 0')
      addColumn(database, 'users', 'locked_until TEXT')
      addColumn(database, 'users', 'last_failed_login_at TEXT')
      database.exec(`
        CREATE TABLE IF NOT EXISTS login_rate_limits (
          key TEXT PRIMARY KEY,
          window_started_at TEXT NOT NULL,
          attempt_count INTEGER NOT NULL DEFAULT 0,
          blocked_until TEXT,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_login_rate_limits_updated ON login_rate_limits(updated_at);
      `)
    },
  },
  {
    version: 6,
    name: 'durable_backup_runs',
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS backup_runs (
          run_id TEXT PRIMARY KEY,
          backup_day TEXT NOT NULL,
          owner_id TEXT NOT NULL,
          fence_token INTEGER NOT NULL UNIQUE,
          stage TEXT NOT NULL,
          lease_expires_at TEXT NOT NULL,
          started_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          committed_at TEXT,
          artifact_prefix TEXT,
          error_code TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_backup_runs_day_stage ON backup_runs(backup_day, stage);
        CREATE INDEX IF NOT EXISTS idx_backup_runs_lease ON backup_runs(stage, lease_expires_at);
      `)
    },
  },
  {
    version: 7,
    name: 'revocable_browser_sessions',
    up(database) {
      addColumn(database, 'users', 'auth_epoch INTEGER NOT NULL DEFAULT 0')
      database.exec(`
        CREATE TABLE IF NOT EXISTS sessions (
          id TEXT PRIMARY KEY,
          token_hash TEXT UNIQUE NOT NULL,
          csrf_hash TEXT NOT NULL,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          auth_epoch INTEGER NOT NULL,
          created_at TEXT NOT NULL,
          last_seen_at TEXT NOT NULL,
          idle_expires_at TEXT NOT NULL,
          absolute_expires_at TEXT NOT NULL,
          revoked_at TEXT,
          revoked_reason TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_sessions_user_active ON sessions(user_id, revoked_at);
        CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(absolute_expires_at, idle_expires_at);
      `)
    },
  },
  {
    version: 8,
    name: 'administrator_mfa',
    up(database) {
      addColumn(database, 'sessions', 'mfa_verified_at TEXT')
      addColumn(database, 'sessions', 'step_up_at TEXT')
      database.exec(`
        CREATE TABLE IF NOT EXISTS mfa_factors (
          id TEXT PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          status TEXT NOT NULL,
          key_version TEXT NOT NULL,
          secret_ciphertext TEXT NOT NULL,
          secret_iv TEXT NOT NULL,
          secret_tag TEXT NOT NULL,
          last_accepted_counter INTEGER,
          recovery_ack_hash TEXT,
          recovery_acknowledged_at TEXT,
          created_at TEXT NOT NULL,
          verified_at TEXT,
          disabled_at TEXT
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_mfa_one_active_factor ON mfa_factors(user_id) WHERE disabled_at IS NULL;
        CREATE TABLE IF NOT EXISTS mfa_recovery_codes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          factor_id TEXT NOT NULL REFERENCES mfa_factors(id) ON DELETE CASCADE,
          code_hash TEXT NOT NULL,
          created_at TEXT NOT NULL,
          used_at TEXT
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_mfa_recovery_hash ON mfa_recovery_codes(user_id,code_hash);
        CREATE TABLE IF NOT EXISTS auth_challenges (
          id TEXT PRIMARY KEY,
          token_hash TEXT UNIQUE NOT NULL,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          purpose TEXT NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          consumed_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_auth_challenge_expiry ON auth_challenges(expires_at,consumed_at);
      `)
    },
  },
  {
    version: 9,
    name: 'billing_document_storage',
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS billing_documents (
          id TEXT PRIMARY KEY,
          original_name TEXT NOT NULL,
          stored_name TEXT UNIQUE NOT NULL,
          document_date TEXT NOT NULL,
          note TEXT NOT NULL DEFAULT '',
          mime_type TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          uploaded_by INTEGER NOT NULL REFERENCES users(id),
          created_at TEXT NOT NULL,
          updated_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_billing_documents_date ON billing_documents(document_date DESC, created_at DESC);
      `)
    },
  },
  {
    version: 10,
    name: 'public_family_contribution_ledger',
    up(database) {
      // Family চাঁদা always counted toward the Accounts totals but was written
      // as 'private', so it never appeared in the public transaction list and
      // the page's own numbers did not reconcile. The roster already publishes
      // each household's paid total, so these rows carry nothing new.
      database.exec(`
        UPDATE transactions SET visibility='public'
        WHERE source_type='family_contribution' AND visibility='private';
      `)
    },
  },
]

export function runMigrations(database) {
  database.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL
  )`)

  const applied = new Set(database.prepare('SELECT version FROM schema_migrations').all().map((row) => row.version))
  const apply = database.transaction((migration) => {
    migration.up(database)
    database.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?,?,?)')
      .run(migration.version, migration.name, now())
  })
  for (const migration of migrations) {
    if (!applied.has(migration.version)) apply(migration)
  }
}

export function migrateDatabase(path, options = {}) {
  const exists = path === ':memory:' || existsSync(path)
  if (!exists && !options.allowCreate) throw new Error(`Database does not exist: ${path}`)
  if (path !== ':memory:' && !exists) mkdirSync(dirname(path), { recursive: true })

  const runtime = openDatabase(':memory:', { wal: false })
  try {
    assertRuntimeSqliteVersion(runtime, options.minimumSqliteVersion ?? MINIMUM_SQLITE_VERSION)
  } finally {
    runtime.close()
  }

  const database = openDatabase(path, { fileMustExist: exists && path !== ':memory:' })
  try {
    runMigrations(database)
    return database.prepare('SELECT MAX(version) AS version FROM schema_migrations').get().version
  } finally {
    database.close()
  }
}

async function main() {
  const path = resolveDatabasePath()
  if (process.env.NODE_ENV === 'production') {
    const { preflightProductionDatabase } = await import('./preflight.js')
    preflightProductionDatabase(path, { mountPath: process.env.RAILWAY_VOLUME_MOUNT_PATH })
  }
  const version = migrateDatabase(path, { allowCreate: process.env.NODE_ENV !== 'production' })
  console.log(`Database schema ready at version ${version}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
