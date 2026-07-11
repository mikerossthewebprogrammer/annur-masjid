import { existsSync, openSync, closeSync, readSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

import { isPathWithin, openDatabase } from './open.js'
import {
  MINIMUM_SQLITE_VERSION,
  assertRuntimeSqliteVersion,
  assertSupportedSchemaVersion,
  validateDatabaseIntegrity,
} from './validate.js'
import { CURRENT_SCHEMA_VERSION } from './migrate.js'

const SQLITE_HEADER = Buffer.from('SQLite format 3\0')

function assertSqliteFile(path) {
  if (!existsSync(path)) throw new Error(`Production database does not exist: ${path}`)
  if (statSync(path).size === 0) throw new Error(`Production database is empty: ${path}`)

  const descriptor = openSync(path, 'r')
  try {
    const header = Buffer.alloc(SQLITE_HEADER.length)
    readSync(descriptor, header, 0, header.length, 0)
    if (!header.equals(SQLITE_HEADER)) throw new Error(`Invalid SQLite header: ${path}`)
  } finally {
    closeSync(descriptor)
  }
}

function assertRecognizableLegacySchema(database) {
  const tables = new Set(database.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((row) => row.name))
  for (const required of ['users', 'transactions', 'settings']) {
    if (!tables.has(required)) throw new Error(`Database schema is unsupported: missing ${required}`)
  }
}

export function preflightProductionDatabase(path, options = {}) {
  const resolvedPath = resolve(path)
  if (options.mountPath && !isPathWithin(resolvedPath, options.mountPath)) {
    throw new Error(`Production database is outside the configured volume mount: ${resolvedPath}`)
  }
  assertSqliteFile(resolvedPath)

  const database = openDatabase(resolvedPath, { readonly: true, fileMustExist: true, wal: false })
  try {
    const sqliteVersion = assertRuntimeSqliteVersion(database, options.minimumSqliteVersion ?? MINIMUM_SQLITE_VERSION)
    validateDatabaseIntegrity(database)
    const schemaVersion = assertSupportedSchemaVersion(database, options.maximumSchemaVersion ?? CURRENT_SCHEMA_VERSION, {
      expectedVersion: options.expectedSchemaVersion,
    })
    if (schemaVersion === 0) assertRecognizableLegacySchema(database)
    return { path: resolvedPath, sqliteVersion, schemaVersion }
  } finally {
    database.close()
  }
}
