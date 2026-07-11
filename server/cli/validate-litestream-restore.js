import { existsSync, lstatSync, realpathSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { validateBackupDatabase } from '../backup/validate.js'
import { isPathWithin, openDatabase, resolveDatabasePath } from '../database/open.js'

function reject(condition, message) {
  if (condition) throw new Error(`Litestream validation rejected: ${message}`)
}

export function validateIsolatedLitestreamRestore(path, env = process.env) {
  const target = resolve(path)
  const live = resolveDatabasePath(env)
  reject(isPathWithin(target, '/data'), 'artifact must be outside /data')
  reject(target === live, 'artifact must not be the live database')
  reject(!existsSync(target), 'artifact does not exist')
  reject(lstatSync(target).isSymbolicLink(), 'artifact must not be a symlink')
  reject(realpathSync(dirname(target)) !== resolve(dirname(target)), 'artifact parent path contains a symlink')
  const database = openDatabase(target, { readonly: true, fileMustExist: true, wal: false })
  try {
    return validateBackupDatabase(database)
  } finally {
    database.close()
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const path = process.argv[2]
  if (!path || process.argv.length !== 3) {
    console.error('Usage: npm run litestream:validate -- /new/isolated.sqlite')
    process.exitCode = 64
  } else {
    try {
      console.log(JSON.stringify(validateIsolatedLitestreamRestore(path)))
    } catch (error) {
      console.error(error.message)
      process.exitCode = 1
    }
  }
}
