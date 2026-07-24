#!/usr/bin/env node

// Deletes explicitly listed Railway volume backups by ID, to recover slots
// under the per-volume plan cap that blocks the deploy gate. Guardrails:
// every requested ID must exist on the volume, schedule-managed backups are
// refused, and validation completes before any deletion starts.

import { listBackups } from './railway-backup-gate.mjs'

const DEFAULT_ENDPOINT = 'https://backboard.railway.com/graphql/v2'

const DELETE_MUTATION = `mutation GateBackupDelete($volumeInstanceId: String!, $volumeInstanceBackupId: String!) {
  volumeInstanceBackupDelete(volumeInstanceId: $volumeInstanceId, volumeInstanceBackupId: $volumeInstanceBackupId)
}`

function requireEnv(name) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is required`)
  return value
}

const endpoint = process.env.RAILWAY_ENDPOINT || DEFAULT_ENDPOINT
const token = requireEnv('RAILWAY_TOKEN')
const tokenType = process.env.RAILWAY_TOKEN_TYPE || 'account'
const volumeInstanceId = requireEnv('RAILWAY_VOLUME_INSTANCE_ID')
const requestedIds = (process.env.BACKUP_IDS || '')
  .split(',')
  .map((part) => part.trim())
  .filter(Boolean)
if (requestedIds.length === 0) throw new Error('BACKUP_IDS is required (comma-separated backup IDs)')

const backups = await listBackups({
  endpoint,
  token,
  tokenType,
  fetchImpl: fetch,
  context: { volumeInstanceId },
})
const backupsById = new Map(backups.map((backup) => [backup.id, backup]))

for (const id of requestedIds) {
  const backup = backupsById.get(id)
  if (!backup) throw new Error(`backup ${id} was not found on the volume; aborting before any deletion`)
  if (/schedule/i.test(backup.name ?? '')) {
    throw new Error(`backup ${id} (${backup.name}) is schedule-managed; refusing to delete`)
  }
}

for (const id of requestedIds) {
  const backup = backupsById.get(id)
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      ...(tokenType === 'project'
        ? { 'Project-Access-Token': token }
        : { Authorization: `Bearer ${token}` }),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      query: DELETE_MUTATION,
      variables: { volumeInstanceId, volumeInstanceBackupId: id },
    }),
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) throw new Error(`delete of ${id} failed with HTTP ${response.status}`)
  const payload = await response.json()
  if (payload.errors?.length) {
    const detail = payload.errors.map((graphqlError) => graphqlError.message).join('; ')
    throw new Error(`delete of ${id} failed: ${detail}`)
  }
  console.log(`Deleted ${id}  ${backup.name}  created=${backup.createdAt}`)
}

console.log(`Deleted ${requestedIds.length} backups; ${backups.length - requestedIds.length} remain on the volume.`)
