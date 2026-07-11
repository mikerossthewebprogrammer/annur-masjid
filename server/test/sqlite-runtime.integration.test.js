import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'

import { CURRENT_SCHEMA_VERSION, migrateDatabase } from '../database/migrate.js'
import { MINIMUM_SQLITE_VERSION, assertRuntimeSqliteVersion, runtimeSqliteVersion } from '../database/validate.js'
import { preflightProductionDatabase } from '../database/preflight.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const serverDirectory = join(__dirname, '..')

function withTempDirectory(prefix, run) {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  try {
    return run(directory)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

test('runtime SQLite meets the production safety floor', () => {
  const database = new Database(':memory:')
  try {
    const version = runtimeSqliteVersion(database)
    assert.doesNotThrow(() => assertRuntimeSqliteVersion(database))
    assert.match(version, /^\d+\.\d+\.\d+$/)
    assert.equal(MINIMUM_SQLITE_VERSION, '3.51.3')
  } finally {
    database.close()
  }
})

test('runtime version validation fails before database migration', () => {
  withTempDirectory('masjid-version-floor-', (directory) => {
    const path = join(directory, 'legacy.sqlite')
    const database = new Database(path)
    database.exec('CREATE TABLE sentinel (value TEXT NOT NULL); INSERT INTO sentinel VALUES (\'unchanged\')')
    database.close()
    const before = readFileSync(path)

    assert.throws(
      () => migrateDatabase(path, { minimumSqliteVersion: '99.0.0' }),
      /SQLite 99\.0\.0 or newer is required/,
    )
    assert.deepEqual(readFileSync(path), before)
  })
})

test('production preflight rejects missing, empty, corrupt, and wrong-path databases without mutation', () => {
  withTempDirectory('masjid-preflight-', (directory) => {
    const mount = join(directory, 'data')
    const missing = join(mount, 'missing.sqlite')
    assert.throws(() => preflightProductionDatabase(missing, { mountPath: mount }), /does not exist/)
    assert.equal(existsSync(missing), false)

    const empty = join(directory, 'empty.sqlite')
    writeFileSync(empty, '')
    assert.throws(() => preflightProductionDatabase(empty, { mountPath: directory }), /empty/)
    assert.equal(statSync(empty).size, 0)

    const corrupt = join(directory, 'corrupt.sqlite')
    writeFileSync(corrupt, 'not a sqlite database')
    const corruptBefore = readFileSync(corrupt)
    assert.throws(() => preflightProductionDatabase(corrupt, { mountPath: directory }), /SQLite header|not a database/)
    assert.deepEqual(readFileSync(corrupt), corruptBefore)

    const validOutsideMount = join(directory, 'outside.sqlite')
    const outsideDatabase = new Database(validOutsideMount)
    outsideDatabase.exec('CREATE TABLE users (id INTEGER PRIMARY KEY); CREATE TABLE transactions (id TEXT PRIMARY KEY); CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
    outsideDatabase.close()
    assert.throws(
      () => preflightProductionDatabase(validOutsideMount, { mountPath: mount }),
      /outside the configured volume mount/,
    )
  })
})

test('production preflight accepts a supported migrated database read-only', () => {
  withTempDirectory('masjid-preflight-valid-', (directory) => {
    const path = join(directory, 'data.sqlite')
    migrateDatabase(path, { allowCreate: true })
    const before = readFileSync(path)

    const result = preflightProductionDatabase(path, { mountPath: directory })

    assert.equal(result.schemaVersion, CURRENT_SCHEMA_VERSION)
    assert.match(result.sqliteVersion, /^\d+\.\d+\.\d+$/)
    assert.deepEqual(readFileSync(path), before)
  })
})

test('importing server modules does not create or migrate the configured database', () => {
  withTempDirectory('masjid-import-side-effect-', (directory) => {
    const path = join(directory, 'should-not-exist.sqlite')
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', "await import('./index.js')"], {
      cwd: serverDirectory,
      env: { ...process.env, NODE_ENV: 'development', DB_PATH: path },
      encoding: 'utf8',
    })

    assert.equal(result.status, 0, result.stderr)
    assert.equal(existsSync(path), false)
  })
})
