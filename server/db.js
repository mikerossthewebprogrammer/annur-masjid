import Database from 'better-sqlite3'
import bcrypt from 'bcryptjs'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))

export function resolveDatabasePath(env = process.env) {
  if (env.DB_PATH) return env.DB_PATH
  if (env.RAILWAY_VOLUME_MOUNT_PATH) return join(env.RAILWAY_VOLUME_MOUNT_PATH, 'data.sqlite')
  return join(__dirname, 'data.sqlite')
}

export const DB_PATH = resolveDatabasePath()

if (process.env.NODE_ENV === 'production' && !process.env.DB_PATH && !process.env.RAILWAY_VOLUME_MOUNT_PATH) {
  throw new Error('Production accounting requires DB_PATH or RAILWAY_VOLUME_MOUNT_PATH on persistent storage.')
}

const now = () => new Date().toISOString()

function hasColumn(database, table, column) {
  return database.prepare(`PRAGMA table_info(${table})`).all().some((item) => item.name === column)
}

function addColumn(database, table, definition) {
  const column = definition.trim().split(/\s+/)[0]
  if (!hasColumn(database, table, column)) database.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`)
}

function runMigrations(database) {
  database.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL
  )`)

  const migrations = [
    {
      version: 1,
      name: 'legacy_core_tables',
      up() {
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
      up() {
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
      up() {
        addColumn(database, 'reminders', 'period_key TEXT')
      },
    },
    {
      version: 4,
      name: 'payment_idempotency',
      up() {
        addColumn(database, 'contribution_payments', 'request_key TEXT')
        database.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_request_key ON contribution_payments(request_key) WHERE request_key IS NOT NULL')
      },
    },
  ]

  const applied = database.prepare('SELECT version FROM schema_migrations').all().map((row) => row.version)
  const apply = database.transaction((migration) => {
    migration.up()
    database.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?,?,?)')
      .run(migration.version, migration.name, now())
  })
  for (const migration of migrations) {
    if (!applied.includes(migration.version)) apply(migration)
  }
}

function seed(database) {
  const userCount = database.prepare('SELECT COUNT(*) AS n FROM users').get().n
  if (userCount === 0) {
    const username = process.env.ADMIN_USERNAME || 'admin'
    const password = process.env.ADMIN_PASSWORD || 'admin123'
    database.prepare(
      'INSERT INTO users (username, password_hash, role, active, created_at) VALUES (?,?,?,1,?)',
    ).run(username, bcrypt.hashSync(password, 10), 'admin', now())
    console.log('\n────────────────────────────────────────')
    console.log('  Seeded initial admin account:')
    console.log(`    username: ${username}`)
    console.log(`    password: ${password}`)
    console.log('  Change this password after first login.')
    console.log('────────────────────────────────────────\n')
  }

  const txnCount = database.prepare('SELECT COUNT(*) AS n FROM transactions').get().n
  if (txnCount === 0 && process.env.SEED_TRANSACTIONS !== 'false') {
    try {
      const rows = JSON.parse(readFileSync(join(__dirname, 'seed-transactions.json'), 'utf8'))
      const insert = database.prepare(
        'INSERT INTO transactions (id,date,type,category,description,party,amount,created_by,created_at) VALUES (@id,@date,@type,@category,@description,@party,@amount,NULL,@created_at)',
      )
      database.transaction((items) => {
        for (const row of items) insert.run({ ...row, created_at: now() })
      })(rows)
      console.log(`Seeded ${rows.length} transactions.`)
    } catch (error) {
      console.warn('No transaction seed loaded:', error.message)
    }
  }

  const hasPrayer = database.prepare("SELECT value FROM settings WHERE key='prayer_times'").get()
  if (!hasPrayer) {
    const defaults = {
      prayers: [
        { name: 'ফজর', ar: 'الفجر', period: 'ভোর', time: '4:42', note: 'ইকামত ৫:০৫' },
        { name: 'যোহর', ar: 'الظهر', period: 'দুপুর', time: '12:10', note: 'ইকামত ১২:৩০' },
        { name: 'আসর', ar: 'العصر', period: 'বিকাল', time: '4:20', note: 'পরবর্তী নামাজ' },
        { name: 'মাগরিব', ar: 'المغرب', period: 'সন্ধ্যা', time: '6:32', note: 'সূর্যাস্তে' },
        { name: 'এশা', ar: 'العشاء', period: 'রাত', time: '7:50', note: 'ইকামত ৮:১০' },
      ],
      jumuah: '1:15',
    }
    database.prepare('INSERT INTO settings (key, value) VALUES (?,?)').run('prayer_times', JSON.stringify(defaults))
  }

  const hasFinance = database.prepare("SELECT value FROM settings WHERE key='finance_settings'").get()
  if (!hasFinance) {
    database.prepare('INSERT INTO settings (key, value) VALUES (?,?)').run('finance_settings', JSON.stringify({ loanDue: 40000 }))
  }
}

export function createDatabase(path = DB_PATH, options = {}) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const database = new Database(path)
  database.pragma('busy_timeout = 5000')
  database.pragma('foreign_keys = ON')
  if (path !== ':memory:') database.pragma('journal_mode = WAL')
  runMigrations(database)
  if (options.seed !== false) seed(database)
  return database
}

export const db = createDatabase()
