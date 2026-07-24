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

const WORKFLOW_QUERY = `query GateWorkflowStatus($workflowId: String!) {
  workflowStatus(workflowId: $workflowId) {
    status
    error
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
// progress"), so each workflow must complete before the next delete request.
async function waitForWorkflow(workflowId, deadline) {
  while (true) {
    const data = await graphqlRequest(WORKFLOW_QUERY, { workflowId })
    const status = data.workflowStatus?.status
    if (status === 'Complete') return
    if (status === 'Error') {
      throw new Error(`delete workflow ${workflowId} failed: ${data.workflowStatus?.error ?? 'unknown'}`)
    }
    if (Date.now() >= deadline) throw new Error('delete workflows did not complete before timeout')
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 2_000))
  }
}

const deadline = Date.now() + 10 * 60_000
for (const id of requestedIds) {
  const backup = backupsById.get(id)
  const data = await graphqlRequest(DELETE_MUTATION, { volumeInstanceId, volumeInstanceBackupId: id })
  const workflowId = data.volumeInstanceBackupDelete?.workflowId
  console.log(`Delete requested: ${id}  ${backup.name}  workflow=${workflowId ?? 'none'}`)
  if (workflowId) await waitForWorkflow(workflowId, deadline)
}

const remaining = await listBackups(listClient)
console.log(`Deleted ${requestedIds.length} backups; ${remaining.length} remain on the volume.`)
