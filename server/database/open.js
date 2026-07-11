import Database from 'better-sqlite3'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DEFAULT_DATABASE_PATH = join(__dirname, '..', 'data.sqlite')

export function resolveDatabasePath(env = process.env) {
  if (env.DB_PATH) return resolve(env.DB_PATH)
  if (env.RAILWAY_VOLUME_MOUNT_PATH) return join(resolve(env.RAILWAY_VOLUME_MOUNT_PATH), 'data.sqlite')
  return DEFAULT_DATABASE_PATH
}

export function isPathWithin(path, directory) {
  const candidate = resolve(path)
  const parent = resolve(directory)
  return candidate === parent || candidate.startsWith(`${parent}${sep}`)
}

export function openDatabase(path, options = {}) {
  const database = new Database(path, {
    readonly: options.readonly === true,
    fileMustExist: options.fileMustExist === true,
  })
  database.pragma(`busy_timeout = ${options.busyTimeout ?? 5000}`)
  database.pragma('foreign_keys = ON')
  if (!options.readonly && path !== ':memory:' && options.wal !== false) {
    database.pragma('journal_mode = WAL')
  }
  return database
}
