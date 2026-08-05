import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import Database from 'better-sqlite3'

import { createDatabase } from '../db.js'
import { CURRENT_SCHEMA_VERSION } from '../database/migrate.js'

test('migrates a legacy database without losing users, transactions, or settings', () => {
  const directory = mkdtempSync(join(tmpdir(), 'masjid-migration-'))
  const path = join(directory, 'legacy.sqlite')
  const legacy = new Database(path)
  legacy.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'editor', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
    CREATE TABLE transactions (id TEXT PRIMARY KEY, date TEXT NOT NULL, type TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL, party TEXT NOT NULL, amount INTEGER NOT NULL, created_by INTEGER, created_at TEXT NOT NULL, updated_at TEXT);
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT INTO users (username,password_hash,role,active,created_at) VALUES ('keeper','hash','admin',1,'2026-01-01T00:00:00.000Z');
    INSERT INTO transactions (id,date,type,category,description,party,amount,created_at) VALUES ('legacy-1','2026-01-02','in','Donation','Legacy gift','Donor',500,'2026-01-02T00:00:00.000Z');
    INSERT INTO settings (key,value) VALUES ('custom','preserve-me');
  `)
  legacy.close()

  const migrated = createDatabase(path, { seed: false })
  try {
    assert.deepEqual(
      migrated.prepare('SELECT username, failed_login_attempts, locked_until, last_failed_login_at, auth_epoch FROM users WHERE id=1').get(),
      { username: 'keeper', failed_login_attempts: 0, locked_until: null, last_failed_login_at: null, auth_epoch: 0 },
    )
    assert.equal(migrated.prepare("SELECT amount FROM transactions WHERE id='legacy-1'").get().amount, 500)
    assert.equal(migrated.prepare("SELECT value FROM settings WHERE key='custom'").get().value, 'preserve-me')
    assert.equal(migrated.prepare("SELECT visibility FROM transactions WHERE id='legacy-1'").get().visibility, 'public')
    assert.equal(migrated.prepare('SELECT MAX(version) AS version FROM schema_migrations').get().version, CURRENT_SCHEMA_VERSION)
    assert.ok(migrated.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='login_rate_limits'").get())
    assert.ok(migrated.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sessions'").get())
    assert.ok(migrated.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='mfa_factors'").get())
    assert.ok(migrated.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='billing_documents'").get())
  } finally {
    migrated.close()
    rmSync(directory, { recursive: true, force: true })
  }
})
