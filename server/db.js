import bcrypt from 'bcryptjs'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { openDatabase, resolveDatabasePath } from './database/open.js'
import { CURRENT_SCHEMA_VERSION, runMigrations } from './database/migrate.js'
import { preflightProductionDatabase } from './database/preflight.js'
import { MINIMUM_SQLITE_VERSION, assertRuntimeSqliteVersion, assertSupportedSchemaVersion } from './database/validate.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const now = () => new Date().toISOString()

export { resolveDatabasePath }
export const DB_PATH = resolveDatabasePath()

function seed(database, env = process.env) {
  const userCount = database.prepare('SELECT COUNT(*) AS n FROM users').get().n
  if (userCount === 0) {
    const username = env.ADMIN_USERNAME || 'admin'
    const password = env.ADMIN_PASSWORD || 'admin123'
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
  if (txnCount === 0 && env.SEED_TRANSACTIONS !== 'false') {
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

/**
 * Development/test compatibility helper. Opens, migrates, and optionally seeds
 * only when explicitly called; importing this module has no database side effect.
 */
export function createDatabase(path = DB_PATH, options = {}) {
  if (path !== ':memory:' && options.fileMustExist !== true) mkdirSync(dirname(path), { recursive: true })
  const database = openDatabase(path, { fileMustExist: options.fileMustExist === true })
  try {
    assertRuntimeSqliteVersion(database, options.minimumSqliteVersion ?? MINIMUM_SQLITE_VERSION)
    runMigrations(database)
    if (options.seed !== false) seed(database, options.env)
    return database
  } catch (error) {
    database.close()
    throw error
  }
}

/** Open an already migrated database for normal application startup. */
export function openApplicationDatabase(options = {}) {
  const env = options.env ?? process.env
  const path = options.path ?? resolveDatabasePath(env)
  const production = options.production ?? env.NODE_ENV === 'production'

  if (production) {
    if (!env.DB_PATH && !env.RAILWAY_VOLUME_MOUNT_PATH) {
      throw new Error('Production accounting requires DB_PATH or RAILWAY_VOLUME_MOUNT_PATH on persistent storage.')
    }
    preflightProductionDatabase(path, {
      mountPath: env.RAILWAY_VOLUME_MOUNT_PATH,
      expectedSchemaVersion: CURRENT_SCHEMA_VERSION,
    })
  }

  if (!production) return createDatabase(path, { env })

  const database = openDatabase(path, { fileMustExist: true })
  try {
    assertRuntimeSqliteVersion(database)
    assertSupportedSchemaVersion(database, CURRENT_SCHEMA_VERSION, { expectedVersion: CURRENT_SCHEMA_VERSION })
    return database
  } catch (error) {
    database.close()
    throw error
  }
}
