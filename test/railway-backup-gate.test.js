import assert from 'node:assert/strict'
import { mkdtemp, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  createBackupGate,
  createSignedAttestation,
  parseArguments,
  validateVolumeInstance,
  verifySignedAttestation,
} from '../scripts/railway-backup-gate.mjs'

const context = {
  projectId: 'project-1',
  environmentId: 'environment-1',
  volumeInstanceId: 'volume-instance-1',
  volumeId: 'volume-1',
  serviceId: 'service-1',
  mountPath: '/data',
  action: 'deploy',
  commitSha: '0123456789abcdef0123456789abcdef01234567',
}

function jsonResponse(payload, ok = true) {
  return { ok, status: ok ? 200 : 500, json: async () => payload }
}

test('parseArguments rejects unsupported actions and malformed commits', () => {
  assert.throws(
    () => parseArguments(['create', '--action', 'delete', '--commit', context.commitSha]),
    /action must be one of deploy, import, migration/,
  )
  assert.throws(
    () => parseArguments(['create', '--action', 'deploy', '--commit', 'main']),
    /commit must be a 40-character git SHA/,
  )
})

test('validateVolumeInstance binds the gate to project, environment, volume, service, and mount', () => {
  const volume = {
    id: context.volumeInstanceId,
    volumeId: context.volumeId,
    environmentId: context.environmentId,
    serviceId: context.serviceId,
    mountPath: context.mountPath,
    currentSizeMB: 20,
    sizeMB: 100,
    environment: { projectId: context.projectId },
  }

  assert.doesNotThrow(() => validateVolumeInstance(volume, context))
  assert.throws(
    () => validateVolumeInstance({ ...volume, environmentId: 'wrong' }, context),
    /environment does not match/,
  )
  assert.throws(
    () => validateVolumeInstance({ ...volume, currentSizeMB: 51 }, context),
    /more than 50% full/,
  )
})

test('createBackupGate polls the Railway workflow and verifies a new named backup', async () => {
  const requests = []
  let listCount = 0
  const fetchImpl = async (_url, options) => {
    const body = JSON.parse(options.body)
    requests.push({ query: body.query, variables: body.variables, authorization: options.headers.Authorization })

    if (body.query.includes('query GateVolume')) {
      return jsonResponse({ data: { volumeInstance: {
        id: context.volumeInstanceId,
        volumeId: context.volumeId,
        environmentId: context.environmentId,
        serviceId: context.serviceId,
        mountPath: context.mountPath,
        currentSizeMB: 20,
        sizeMB: 100,
        environment: { projectId: context.projectId },
        volume: { id: context.volumeId, name: 'production-data' },
        service: { id: context.serviceId, name: 'annur-masjid' },
      } } })
    }
    if (body.query.includes('query GateBackupList')) {
      listCount += 1
      return jsonResponse({ data: { volumeInstanceBackupList: listCount === 1 ? [] : [{
        id: 'backup-1',
        name: body.variables.expectedName ?? 'gate-deploy-0123456789ab-1700000000000',
        createdAt: '2026-07-11T00:00:00.000Z',
        expiresAt: null,
        usedMB: 20,
        referencedMB: 0,
      }] } })
    }
    if (body.query.includes('mutation GateBackupCreate')) {
      assert.match(body.variables.name, /^gate-deploy-0123456789ab-/)
      return jsonResponse({ data: { volumeInstanceBackupCreate: { workflowId: 'workflow-1' } } })
    }
    if (body.query.includes('query GateWorkflowStatus')) {
      return jsonResponse({ data: { workflowStatus: { status: 'Complete', error: null } } })
    }
    throw new Error(`Unexpected query: ${body.query}`)
  }

  const result = await createBackupGate({
    endpoint: 'https://backboard.railway.com/graphql/v2',
    token: 'super-secret-token',
    context,
    fetchImpl,
    now: () => 1_700_000_000_000,
    sleep: async () => {},
    pollIntervalMs: 1,
    timeoutMs: 100,
  })

  assert.equal(result.backup.id, 'backup-1')
  assert.equal(result.workflowId, 'workflow-1')
  assert.ok(requests.every((request) => request.authorization === 'Bearer super-secret-token'))
})

test('createBackupGate fails closed on GraphQL errors without exposing the token', async () => {
  const fetchImpl = async () => jsonResponse({ errors: [{ message: 'denied' }] })
  await assert.rejects(
    createBackupGate({
      endpoint: 'https://backboard.railway.com/graphql/v2',
      token: 'never-print-this-token',
      context,
      fetchImpl,
      now: () => Date.now(),
      sleep: async () => {},
      pollIntervalMs: 1,
      timeoutMs: 10,
    }),
    (error) => {
      assert.match(error.message, /Railway GraphQL request failed/)
      assert.doesNotMatch(error.message, /never-print-this-token/)
      return true
    },
  )
})

test('project tokens use Railway project-token authentication', async () => {
  let observedHeaders
  const fetchImpl = async (_url, options) => {
    observedHeaders = options.headers
    return jsonResponse({ errors: [{ message: 'stop after authentication check' }] })
  }
  await assert.rejects(createBackupGate({
    endpoint: 'https://backboard.railway.com/graphql/v2',
    token: 'project-token',
    tokenType: 'project',
    context,
    fetchImpl,
  }))
  assert.equal(observedHeaders['Project-Access-Token'], 'project-token')
  assert.equal(observedHeaders.Authorization, undefined)
})

test('signed attestation is bound, expires, and can be consumed only once', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'backup-gate-'))
  const attestationPath = join(directory, 'attestation.json')
  const secret = 'a'.repeat(64)
  const issuedAtMs = Date.parse('2026-07-11T00:00:00.000Z')
  const attestation = createSignedAttestation({
    secret,
    context,
    backup: { id: 'backup-1', name: 'gate-deploy-0123456789ab-1' },
    workflowId: 'workflow-1',
    issuedAtMs,
    ttlSeconds: 600,
    nonce: 'nonce-1',
  })

  await import('node:fs/promises').then(({ writeFile }) => writeFile(attestationPath, `${JSON.stringify(attestation)}\n`, { mode: 0o600 }))
  const verified = await verifySignedAttestation({
    attestationPath,
    secret,
    expectedContext: context,
    nowMs: issuedAtMs + 1_000,
    consume: true,
  })

  assert.equal(verified.backupId, 'backup-1')
  assert.equal((await stat(`${attestationPath}.consumed`)).mode & 0o777, 0o600)
  assert.match(await readFile(`${attestationPath}.consumed`, 'utf8'), /backup-1/)
  await assert.rejects(
    verifySignedAttestation({
      attestationPath,
      secret,
      expectedContext: context,
      nowMs: issuedAtMs + 2_000,
      consume: true,
    }),
    /already been consumed/,
  )
  await assert.rejects(
    verifySignedAttestation({
      attestationPath,
      secret,
      expectedContext: { ...context, action: 'migration' },
      nowMs: issuedAtMs + 2_000,
      consume: false,
    }),
    /action does not match/,
  )
  await assert.rejects(
    verifySignedAttestation({
      attestationPath,
      secret,
      expectedContext: context,
      nowMs: issuedAtMs + 601_000,
      consume: false,
    }),
    /expired/,
  )
})
