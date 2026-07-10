import Database from 'better-sqlite3'
import bcrypt from 'bcryptjs'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DB_PATH = process.env.DB_PATH || join(__dirname, 'data.sqlite')

export const db = new Database(DB_PATH)
db.pragma('journal_mode = WAL')

// ---- Schema (each statement run individually) ----
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'editor',   -- 'admin' | 'editor'
    active        INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS transactions (
    id          TEXT PRIMARY KEY,
    date        TEXT NOT NULL,        -- YYYY-MM-DD
    type        TEXT NOT NULL,        -- 'in' | 'out'
    category    TEXT NOT NULL,
    description TEXT NOT NULL,
    party       TEXT NOT NULL,        -- donor / payee / source
    amount      INTEGER NOT NULL,     -- whole taka, positive
    created_by  INTEGER,
    created_at  TEXT NOT NULL,
    updated_at  TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
]
for (const stmt of SCHEMA) db.prepare(stmt).run()

const now = () => new Date().toISOString()

// ---- Seed: one admin on first run ----
const userCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n
if (userCount === 0) {
  const username = process.env.ADMIN_USERNAME || 'admin'
  const password = process.env.ADMIN_PASSWORD || 'admin123'
  const hash = bcrypt.hashSync(password, 10)
  db.prepare(
    'INSERT INTO users (username, password_hash, role, active, created_at) VALUES (?,?,?,1,?)',
  ).run(username, hash, 'admin', now())
  console.log('\n────────────────────────────────────────')
  console.log('  Seeded initial admin account:')
  console.log(`    username: ${username}`)
  console.log(`    password: ${password}`)
  console.log('  Change this password after first login.')
  console.log('────────────────────────────────────────\n')
}

// ---- Seed: transaction ledger on first run ----
const txnCount = db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n
if (txnCount === 0) {
  try {
    const seed = JSON.parse(readFileSync(join(__dirname, 'seed-transactions.json'), 'utf8'))
    const insert = db.prepare(
      'INSERT INTO transactions (id,date,type,category,description,party,amount,created_by,created_at) VALUES (@id,@date,@type,@category,@description,@party,@amount,NULL,@created_at)',
    )
    const insertMany = db.transaction((rows) => {
      for (const r of rows) insert.run({ ...r, created_at: now() })
    })
    insertMany(seed)
    console.log(`Seeded ${seed.length} transactions.`)
  } catch (e) {
    console.warn('No transaction seed loaded:', e.message)
  }
}

// ---- Seed: default prayer times ----
const hasPrayer = db.prepare("SELECT value FROM settings WHERE key='prayer_times'").get()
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
  db.prepare('INSERT INTO settings (key, value) VALUES (?,?)').run('prayer_times', JSON.stringify(defaults))
  console.log('Seeded default prayer times.')
}
