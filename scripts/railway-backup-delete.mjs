#!/usr/bin/env node

// Deletes explicitly listed Railway volume backups by ID, to recover slots
// under the per-volume plan cap that blocks the deploy gate. Guardrails:
// every requested ID must exist on the volume, schedule-managed backups are
// refused, and validation completes before any deletion starts. Deletion is
// asynchronous on Railway's side, so each returned workflow is polled to
// completion and the final backup count is re-read from the API.

import { listBackups } from './railway-backup-gate.mjs'

const DEFAULT_ENDPOINT = 'https://backboard.railway.com/graphql/v2'

const DELETE_MUTATION = `mutation GateBackupDelete($volumeInstanceId: String!, $volumeInstanceBackupId: String!) {
  volumeInstanceBackupDelete(volumeInstanceId: $volumeInstanceId, volumeInstanceBackupId: $volumeInstanceBackupId) {
    workflowId
  }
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

async function graphqlRequest(query, variables) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      ...(tokenType === 'project'
        ? { 'Project-Access-Token': token }
        : { Authorization: `Bearer ${token}` }),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) throw new Error(`Railway GraphQL request failed with HTTP ${response.status}`)
  const payload = await response.json()
  if (payload.errors?.length) {
    const detail = payload.errors.map((graphqlError) => graphqlError.message).join('; ')
    throw new Error(`Railway GraphQL request failed: ${detail}`)
  }
  if (!payload.data) throw new Error('Railway GraphQL response did not include data')
  return payload.data
}

const listClient = { endpoint, token, tokenType, fetchImpl: fetch, context: { volumeInstanceId } }
const backups = await listBackups(listClient)
const backupsById = new Map(backups.map((backup) => [backup.id, backup]))

for (const id of requestedIds) {
  const backup = backupsById.get(id)
  if (!backup) throw new Error(`backup ${id} was not found on the volume; aborting before any deletion`)
  if (/schedule/i.test(backup.name ?? '')) {
    throw new Error(`backup ${id} (${backup.name}) is schedule-managed; refusing to delete`)
  }
}

// Railway serializes backup deletion per volume ("Backup deletion already in
// progress") and its workflowStatus query rejects deletion workflow IDs, so
// completion is observed through the backup list instead: retry a delete
// while the volume lock is held, then wait until the ID leaves the list.
function sleep(milliseconds) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds))
}

async function requestDeleteWithRetry(id, deadline) {
  while (true) {
    try {
      const data = await graphqlRequest(DELETE_MUTATION, { volumeInstanceId, volumeInstanceBackupId: id })
      return data.volumeInstanceBackupDelete?.workflowId ?? null
    } catch (error) {
      if (!/already in progress/i.test(error.message)) throw error
      if (Date.now() >= deadline) throw new Error('previous deletion did not release the volume before timeout')
      await sleep(3_000)
    }
  }
}

async function waitForRemoval(id, deadline) {
  while (true) {
    const current = await listBackups(listClient)
    if (!current.some((backup) => backup.id === id)) return
    if (Date.now() >= deadline) throw new Error(`backup ${id} was still present after timeout`)
    await sleep(3_000)
  }
}

const deadline = Date.now() + 10 * 60_000
for (const id of requestedIds) {
  const backup = backupsById.get(id)
  const workflowId = await requestDeleteWithRetry(id, deadline)
  console.log(`Delete requested: ${id}  ${backup.name}  workflow=${workflowId ?? 'none'}`)
  await waitForRemoval(id, deadline)
  console.log(`Deleted: ${id}  ${backup.name}`)
}

const remaining = await listBackups(listClient)
console.log(`Deleted ${requestedIds.length} backups; ${remaining.length} remain on the volume.`)
