export const MINIMUM_SQLITE_VERSION = '3.51.3'

function versionParts(version) {
  const parts = String(version).split('.').map((value) => Number(value))
  if (parts.length !== 3 || parts.some((value) => !Number.isInteger(value) || value < 0)) {
    throw new Error(`Invalid SQLite version: ${version}`)
  }
  return parts
}

export function compareVersions(left, right) {
  const leftParts = versionParts(left)
  const rightParts = versionParts(right)
  for (let index = 0; index < 3; index += 1) {
    if (leftParts[index] !== rightParts[index]) return leftParts[index] - rightParts[index]
  }
  return 0
}

export function runtimeSqliteVersion(database) {
  return database.prepare('SELECT sqlite_version() AS version').get().version
}

export function assertRuntimeSqliteVersion(database, minimum = MINIMUM_SQLITE_VERSION) {
  const current = runtimeSqliteVersion(database)
  if (compareVersions(current, minimum) < 0) {
    throw new Error(`SQLite ${minimum} or newer is required; runtime provides ${current}`)
  }
  return current
}

export function schemaVersion(database) {
  const table = database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get()
  if (!table) return 0
  return database.prepare('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations').get().version
}

export function assertSupportedSchemaVersion(database, maximumVersion, options = {}) {
  const current = schemaVersion(database)
  if (current > maximumVersion) {
    throw new Error(`Database schema version ${current} is newer than supported version ${maximumVersion}`)
  }
  if (options.expectedVersion != null && current !== options.expectedVersion) {
    throw new Error(`Database schema version ${current} does not match expected version ${options.expectedVersion}`)
  }
  return current
}

export function validateDatabaseIntegrity(database) {
  const rows = database.pragma('integrity_check')
  if (rows.length !== 1 || rows[0].integrity_check !== 'ok') {
    throw new Error(`Database integrity check failed: ${rows.map((row) => row.integrity_check).join('; ')}`)
  }
}
