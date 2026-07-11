import { KMSClient } from '@aws-sdk/client-kms'
import { S3Client } from '@aws-sdk/client-s3'
import { randomUUID } from 'node:crypto'

import { openApplicationDatabase } from '../db.js'
import { acquireBackupLease } from '../backup/scheduler.js'
import { runBackupPipeline } from '../backup/snapshot.js'
import { purposeCredentials } from '../security/aws-credentials.js'
import { createRuntimeAlerts } from '../backup/runtime-alerts.js'

function required(name) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is required for encrypted backups`)
  return value
}

const backupCredentials = purposeCredentials(process.env, 'BACKUP')
const database = openApplicationDatabase()
const ownerId = `cli-${randomUUID()}`
const lease = acquireBackupLease(database, { ownerId, backupDay: new Date().toISOString().slice(0, 10) })

try {
  if (!lease.acquired) throw new Error(`Backup already active: ${lease.activeRunId}`)
  const alerts = createRuntimeAlerts(process.env)
  const result = await runBackupPipeline({
    database,
    lease,
    kmsClient: new KMSClient({ credentials: backupCredentials }),
    s3Client: new S3Client({ credentials: backupCredentials }),
    kmsKeyId: required('BACKUP_KMS_KEY_ID'),
    s3KmsKeyId: required('BACKUP_S3_KMS_KEY_ID'),
    bucket: required('BACKUP_S3_BUCKET'),
    alerts,
  })
  console.log(JSON.stringify({ status: 'committed', runId: result.runId, tiers: result.uploaded.length }))
} finally {
  database.close()
}
