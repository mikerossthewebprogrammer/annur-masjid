#!/usr/bin/env node

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { appendFile, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ACTIONS = new Set(['deploy', 'import', 'migration'])
const DEFAULT_ENDPOINT = 'https://backboard.railway.com/graphql/v2'

const VOLUME_QUERY = `query GateVolume($id: String!) {
  volumeInstance(id: $id) {
    id
    volumeId
    environmentId
    serviceId
    mountPath
    currentSizeMB
    sizeMB
    environment { projectId }
    volume { id name }
    service { id name }
  }
}`

const BACKUP_LIST_QUERY = `query GateBackupList($volumeInstanceId: String!) {
  volumeInstanceBackupList(volumeInstanceId: $volumeInstanceId) {
    id
    name
    createdAt
    expiresAt
    usedMB
    referencedMB
  }
}`

const BACKUP_CREATE_MUTATION = `mutation GateBackupCreate($volumeInstanceId: String!, $name: String) {
  volumeInstanceBackupCreate(volumeInstanceId: $volumeInstanceId, name: $name) {
    workflowId
  }
}`

const WORKFLOW_QUERY = `query GateWorkflowStatus($workflowId: String!) {
  workflowStatus(workflowId: $workflowId) {
    status
    error
  }
}`

function requireValue(value, name) {
  if (!value) throw new Error(`${name} is required`)
  return value
}

function positiveInteger(value, fallback, name) {
  if (value == null || value === '') return fallback
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error(`${name} must be a positive integer`)
  return parsed
}

export function parseArguments(argv) {
  const [command, ...rest] = argv
  if (!['create', 'verify'].includes(command)) throw new Error('command must be create or verify')
  const options = { command, consume: false }
  for (let index = 0; index < rest.length; index += 1) {
    const argument = rest[index]
    if (argument === '--consume') {
      options.consume = true
      continue
    }
    if (!argument.startsWith('--')) throw new Error(`unexpected argument: ${argument}`)
    const key = argument.slice(2).replace(/-([a-z])/g, (_match, letter) => letter.toUpperCase())
    const value = rest[index + 1]
    if (!value || value.startsWith('--')) throw new Error(`${argument} requires a value`)
    options[key] = value
    index += 1
  }
  if (!ACTIONS.has(options.action)) throw new Error('action must be one of deploy, import, migration')
  if (!/^[0-9a-f]{40}$/i.test(options.commit ?? '')) throw new Error('commit must be a 40-character git SHA')
  return options
}

export function validateVolumeInstance(volume, expected) {
  if (!volume || volume.id !== expected.volumeInstanceId) throw new Error('Railway volume instance does not match')
  if (volume.environment?.projectId !== expected.projectId) throw new Error('Railway project does not match')
  if (volume.environmentId !== expected.environmentId) throw new Error('Railway environment does not match')
  if (volume.volumeId !== expected.volumeId || volume.volume?.id && volume.volume.id !== expected.volumeId) {
    throw new Error('Railway volume does not match')
  }
  if (volume.serviceId !== expected.serviceId || volume.service?.id && volume.service.id !== expected.serviceId) {
    throw new Error('Railway service does not match')
  }
  if (volume.mountPath !== expected.mountPath) throw new Error('Railway volume mount path does not match')
  if (!Number.isFinite(volume.currentSizeMB) || !Number.isFinite(volume.sizeMB) || volume.sizeMB <= 0) {
    throw new Error('Railway volume capacity is unavailable')
  }
  if (volume.currentSizeMB > volume.sizeMB * 0.5) {
    throw new Error('Railway volume is more than 50% full; manual backup admission failed')
  }
}

async function graphql({ endpoint, token, tokenType, query, variables, fetchImpl }) {
  let response
  try {
    response = await fetchImpl(endpoint, {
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
  } catch {
    throw new Error('Railway GraphQL request failed before receiving a response')
  }
  if (!response.ok) throw new Error(`Railway GraphQL request failed with HTTP ${response.status}`)
  let payload
  try {
    payload = await response.json()
  } catch {
    throw new Error('Railway GraphQL returned invalid JSON')
  }
  if (payload.errors?.length) {
    // Surface the API's own reason (auth, scope, schema) so CI failures are
    // diagnosable. Responses never carry the token, so this stays redaction-safe.
    const detail = payload.errors
      .slice(0, 3)
      .map((graphqlError) => {
        const path = Array.isArray(graphqlError.path) ? graphqlError.path.join('.') : null
        const code = graphqlError.extensions?.code
        return [path, graphqlError.message, code && `[${code}]`].filter(Boolean).join(': ')
      })
      .join('; ')
    throw new Error(`Railway GraphQL request failed (${payload.errors.length} errors): ${detail}`)
  }
  if (!payload.data) throw new Error('Railway GraphQL response did not include data')
  return payload.data
}

export async function listBackups(client) {
  const data = await graphql({
    ...client,
    query: BACKUP_LIST_QUERY,
    variables: { volumeInstanceId: client.context.volumeInstanceId },
  })
  if (!Array.isArray(data.volumeInstanceBackupList)) throw new Error('Railway backup list was unavailable')
  return data.volumeInstanceBackupList
}

export async function createBackupGate({
  endpoint = DEFAULT_ENDPOINT,
  token,
  tokenType = 'account',
  context,
  fetchImpl = fetch,
  now = Date.now,
  sleep = (milliseconds) => new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds)),
  pollIntervalMs = 2_000,
  timeoutMs = 10 * 60_000,
}) {
  requireValue(token, 'RAILWAY_TOKEN')
  if (!['account', 'project'].includes(tokenType)) throw new Error('RAILWAY_TOKEN_TYPE must be account or project')
  const client = { endpoint, token, tokenType, context, fetchImpl }
  const volumeData = await graphql({
    ...client,
    query: VOLUME_QUERY,
    variables: { id: context.volumeInstanceId },
  })
  validateVolumeInstance(volumeData.volumeInstance, context)

  const existingBackupIds = new Set((await listBackups(client)).map((backup) => backup.id))
  const startedAt = now()
  const backupName = `gate-${context.action}-${context.commitSha.slice(0, 12)}-${startedAt}`
  const createData = await graphql({
    ...client,
    query: BACKUP_CREATE_MUTATION,
    variables: { volumeInstanceId: context.volumeInstanceId, name: backupName },
  })
  const workflowId = createData.volumeInstanceBackupCreate?.workflowId
  if (!workflowId) throw new Error('Railway did not return a backup workflow ID')

  const deadline = startedAt + timeoutMs
  while (true) {
    const workflowData = await graphql({
      ...client,
      query: WORKFLOW_QUERY,
      variables: { workflowId },
    })
    const status = workflowData.workflowStatus?.status
    if (status === 'Complete') break
    if (status === 'Error') throw new Error('Railway backup workflow failed')
    if (status === 'NotFound') throw new Error('Railway backup workflow was not found')
    if (status !== 'Running') throw new Error('Railway backup workflow returned an unknown status')
    if (now() >= deadline) throw new Error('Railway backup workflow timed out')
    await sleep(pollIntervalMs)
  }

  while (true) {
    const backups = await listBackups(client)
    const backup = backups.find((candidate) => candidate.name === backupName && !existingBackupIds.has(candidate.id))
    if (backup) return { backup, backupName, workflowId, volume: volumeData.volumeInstance }
    if (now() >= deadline) throw new Error('Completed Railway backup did not appear in the backup list before timeout')
    await sleep(pollIntervalMs)
  }
}

function secretBuffer(secret) {
  const value = Buffer.from(requireValue(secret, 'BACKUP_GATE_ATTESTATION_SECRET'), 'utf8')
  if (value.length < 32) throw new Error('BACKUP_GATE_ATTESTATION_SECRET must be at least 32 bytes')
  return value
}

function signatureFor(payload, secret) {
  return createHmac('sha256', secretBuffer(secret)).update(payload).digest('base64url')
}

export function createSignedAttestation({
  secret,
  context,
  backup,
  workflowId,
  issuedAtMs = Date.now(),
  ttlSeconds = 15 * 60,
  nonce = randomBytes(24).toString('base64url'),
}) {
  const payload = {
    version: 1,
    issuer: 'annur-railway-backup-gate',
    projectId: context.projectId,
    environmentId: context.environmentId,
    volumeInstanceId: context.volumeInstanceId,
    volumeId: context.volumeId,
    serviceId: context.serviceId,
    mountPath: context.mountPath,
    action: context.action,
    commitSha: context.commitSha.toLowerCase(),
    backupId: requireValue(backup?.id, 'backup ID'),
    backupName: requireValue(backup?.name, 'backup name'),
    workflowId: requireValue(workflowId, 'workflow ID'),
    nonce,
    issuedAt: new Date(issuedAtMs).toISOString(),
    expiresAt: new Date(issuedAtMs + ttlSeconds * 1_000).toISOString(),
  }
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return { version: 1, algorithm: 'HS256', payload: encodedPayload, signature: signatureFor(encodedPayload, secret) }
}

function assertAttestationContext(payload, expected) {
  for (const key of ['projectId', 'environmentId', 'volumeInstanceId', 'volumeId', 'serviceId', 'mountPath', 'action']) {
    if (payload[key] !== expected[key]) throw new Error(`attestation ${key.replace(/Id$/, '')} does not match`)
  }
  if (payload.commitSha !== expected.commitSha.toLowerCase()) throw new Error('attestation commit does not match')
}

export async function verifySignedAttestation({
  attestationPath,
  secret,
  expectedContext,
  nowMs = Date.now(),
  consume = false,
}) {
  requireValue(attestationPath, 'attestation path')
  const consumedPath = `${attestationPath}.consumed`
  let attestation
  try {
    attestation = JSON.parse(await readFile(attestationPath, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('attestation file does not exist')
    throw new Error('attestation file is invalid')
  }
  if (attestation.version !== 1 || attestation.algorithm !== 'HS256' || !attestation.payload || !attestation.signature) {
    throw new Error('attestation format is invalid')
  }
  const expectedSignature = Buffer.from(signatureFor(attestation.payload, secret), 'base64url')
  const receivedSignature = Buffer.from(attestation.signature, 'base64url')
  if (expectedSignature.length !== receivedSignature.length || !timingSafeEqual(expectedSignature, receivedSignature)) {
    throw new Error('attestation signature is invalid')
  }

  let payload
  try {
    payload = JSON.parse(Buffer.from(attestation.payload, 'base64url').toString('utf8'))
  } catch {
    throw new Error('attestation payload is invalid')
  }
  if (payload.version !== 1 || payload.issuer !== 'annur-railway-backup-gate') throw new Error('attestation issuer is invalid')
  assertAttestationContext(payload, expectedContext)
  const issuedAt = Date.parse(payload.issuedAt)
  const expiresAt = Date.parse(payload.expiresAt)
  if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt) || issuedAt > nowMs + 30_000) {
    throw new Error('attestation time bounds are invalid')
  }
  if (expiresAt <= nowMs) throw new Error('attestation has expired')
  if (!payload.backupId || !payload.backupName || !payload.workflowId || !payload.nonce) {
    throw new Error('attestation evidence is incomplete')
  }

  if (consume) {
    const digest = createHash('sha256').update(attestation.payload).digest('hex')
    try {
      await writeFile(consumedPath, `${JSON.stringify({
        backupId: payload.backupId,
        action: payload.action,
        commitSha: payload.commitSha,
        consumedAt: new Date(nowMs).toISOString(),
        digest,
      })}\n`, { flag: 'wx', mode: 0o600 })
    } catch (error) {
      if (error.code === 'EEXIST') throw new Error('attestation has already been consumed')
      throw error
    }
  }
  return payload
}

async function sendEvent({ url, required, event, fetchImpl = fetch }) {
  if (!url) return
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw new Error('BACKUP_ALERT_WEBHOOK_URL is invalid')
  }
  if (parsed.protocol !== 'https:') throw new Error('BACKUP_ALERT_WEBHOOK_URL must use HTTPS')
  try {
    const response = await fetchImpl(parsed, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
  } catch {
    if (required) throw new Error('required backup alert delivery failed')
    process.stderr.write('Warning: optional backup alert delivery failed\n')
  }
}

function contextFromEnvironment(options, env) {
  return {
    projectId: requireValue(env.RAILWAY_PROJECT_ID, 'RAILWAY_PROJECT_ID'),
    environmentId: requireValue(env.RAILWAY_ENVIRONMENT_ID, 'RAILWAY_ENVIRONMENT_ID'),
    volumeInstanceId: requireValue(env.RAILWAY_VOLUME_INSTANCE_ID, 'RAILWAY_VOLUME_INSTANCE_ID'),
    volumeId: requireValue(env.RAILWAY_VOLUME_ID, 'RAILWAY_VOLUME_ID'),
    serviceId: requireValue(env.RAILWAY_SERVICE_ID, 'RAILWAY_SERVICE_ID'),
    mountPath: env.RAILWAY_VOLUME_MOUNT_PATH || '/data',
    action: options.action,
    commitSha: options.commit,
  }
}

async function appendGithubOutputs(values, env) {
  if (!env.GITHUB_OUTPUT) return
  const lines = Object.entries(values).map(([key, value]) => `${key}=${value}\n`).join('')
  await appendFile(env.GITHUB_OUTPUT, lines, { encoding: 'utf8' })
}

async function runCli(argv = process.argv.slice(2), env = process.env) {
  const options = parseArguments(argv)
  const context = contextFromEnvironment(options, env)
  const attestationPath = resolve(requireValue(options.attestationFile, '--attestation-file'))
  const secret = requireValue(env.BACKUP_GATE_ATTESTATION_SECRET, 'BACKUP_GATE_ATTESTATION_SECRET')

  if (options.command === 'verify') {
    const payload = await verifySignedAttestation({
      attestationPath,
      secret,
      expectedContext: context,
      consume: options.consume,
    })
    await appendGithubOutputs({ backup_id: payload.backupId, backup_workflow_id: payload.workflowId }, env)
    process.stdout.write(`Verified Railway backup gate for ${payload.action} at ${payload.commitSha.slice(0, 12)}\n`)
    return
  }

  const startedAt = new Date().toISOString()
  try {
    const result = await createBackupGate({
      endpoint: env.RAILWAY_API_ENDPOINT || DEFAULT_ENDPOINT,
      token: requireValue(env.RAILWAY_TOKEN, 'RAILWAY_TOKEN'),
      tokenType: env.RAILWAY_TOKEN_TYPE || 'account',
      context,
      pollIntervalMs: positiveInteger(env.BACKUP_GATE_POLL_INTERVAL_MS, 2_000, 'BACKUP_GATE_POLL_INTERVAL_MS'),
      timeoutMs: positiveInteger(env.BACKUP_GATE_TIMEOUT_MS, 10 * 60_000, 'BACKUP_GATE_TIMEOUT_MS'),
    })
    const ttlSeconds = positiveInteger(env.BACKUP_GATE_ATTESTATION_TTL_SECONDS, 15 * 60, 'BACKUP_GATE_ATTESTATION_TTL_SECONDS')
    if (ttlSeconds > 3_600) throw new Error('BACKUP_GATE_ATTESTATION_TTL_SECONDS must not exceed 3600')
    const attestation = createSignedAttestation({
      secret,
      context,
      backup: result.backup,
      workflowId: result.workflowId,
      ttlSeconds,
    })
    await writeFile(attestationPath, `${JSON.stringify(attestation)}\n`, { mode: 0o600 })
    await sendEvent({
      url: env.BACKUP_ALERT_WEBHOOK_URL,
      required: env.BACKUP_ALERT_REQUIRED === 'true',
      event: {
        version: 1,
        type: 'railway.backup_gate.succeeded',
        occurredAt: new Date().toISOString(),
        startedAt,
        projectId: context.projectId,
        environmentId: context.environmentId,
        volumeId: context.volumeId,
        volumeInstanceId: context.volumeInstanceId,
        serviceId: context.serviceId,
        action: context.action,
        commitSha: context.commitSha,
        backupId: result.backup.id,
        workflowId: result.workflowId,
      },
    })
    await appendGithubOutputs({
      backup_id: result.backup.id,
      backup_workflow_id: result.workflowId,
      attestation_file: attestationPath,
    }, env)
    process.stdout.write(`Created and verified Railway backup ${result.backup.id} for ${context.action} at ${context.commitSha.slice(0, 12)}\n`)
  } catch (error) {
    await sendEvent({
      url: env.BACKUP_ALERT_WEBHOOK_URL,
      required: false,
      event: {
        version: 1,
        type: 'railway.backup_gate.failed',
        occurredAt: new Date().toISOString(),
        startedAt,
        projectId: context.projectId,
        environmentId: context.environmentId,
        volumeId: context.volumeId,
        volumeInstanceId: context.volumeInstanceId,
        serviceId: context.serviceId,
        action: context.action,
        commitSha: context.commitSha,
        errorCategory: error.message,
      },
    })
    throw error
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  runCli().catch((error) => {
    process.stderr.write(`Railway backup gate failed: ${error.message}\n`)
    process.exitCode = 1
  })
}
