import { preflightProductionDatabase } from '../database/preflight.js'
import { resolveDatabasePath } from '../database/open.js'

const path = resolveDatabasePath()
const result = preflightProductionDatabase(path, { mountPath: process.env.RAILWAY_VOLUME_MOUNT_PATH })
console.log(JSON.stringify({ status: 'ready', sqliteVersion: result.sqliteVersion, schemaVersion: result.schemaVersion }))
