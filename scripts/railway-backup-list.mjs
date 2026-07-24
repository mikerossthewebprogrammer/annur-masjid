#!/usr/bin/env node

// Read-only listing of Railway volume backups, for diagnosing the per-volume
// backup cap that blocks the deploy gate. Prints names, dates, and sizes only;
// never the token.

import { listBackups } from './railway-backup-gate.mjs'

const DEFAULT_ENDPOINT = 'https://backboard.railway.com/graphql/v2'

function requireEnv(name) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is required`)
  return value
}

const context = { volumeInstanceId: requireEnv('RAILWAY_VOLUME_INSTANCE_ID') }
const backups = await listBackups({
  endpoint: process.env.RAILWAY_ENDPOINT || DEFAULT_ENDPOINT,
  token: requireEnv('RAILWAY_TOKEN'),
  tokenType: process.env.RAILWAY_TOKEN_TYPE || 'account',
  fetchImpl: fetch,
  context,
})

const sorted = [...backups].sort((first, second) => String(first.createdAt).localeCompare(String(second.createdAt)))
console.log(`Backups on volume instance ${context.volumeInstanceId}: ${sorted.length}`)
for (const backup of sorted) {
  console.log(
    [
      backup.id,
      backup.name,
      `created=${backup.createdAt}`,
      `expires=${backup.expiresAt ?? 'never'}`,
      `usedMB=${backup.usedMB}`,
      `referencedMB=${backup.referencedMB}`,
    ].join('  '),
  )
}
