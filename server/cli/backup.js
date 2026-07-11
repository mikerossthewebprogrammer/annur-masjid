import { KMSClient } from '@aws-sdk/client-kms'
import { S3Client } from '@aws-sdk/client-s3'
import { CloudWatchClient } from '@aws-sdk/client-cloudwatch'
import { randomUUID } from 'node:crypto'

import { openApplicationDatabase } from '../db.js'
import { createBackupAlerts } from '../backup/alerts.js'
import { acquireBackupLease } from '../backup/scheduler.js'
import { runBackupPipeline } from '../backup/snapshot.js'
import { purposeCredentials } from '../security/aws-credentials.js'

function required(name) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is required for encrypted backups`)
  return value
}

const backupCredentials = purposeCredentials(process.env, 'BACKUP')
const alertCredentials = process.env.BACKUP_CLOUDWATCH_NAMESPACE
  ? purposeCredentials(process.env, 'ALERT')
  : null
const database = openApplicationDatabase()
const ownerId = `cli-${randomUUID()}`
const lease = acquireBackupLease(database, { ownerId, backupDay: new Date().toISOString().slice(0, 10) })

try {
  if (!lease.acquired) throw new Error(`Backup already active: ${lease.activeRunId}`)
  const alerts = createBackupAlerts({
    webhookUrl: process.env.BACKUP_ALERT_WEBHOOK_URL,
    webhookToken: process.env.BACKUP_ALERT_WEBHOOK_TOKEN,
    namespace: process.env.BACKUP_CLOUDWATCH_NAMESPACE,
    environment: process.env.RAILWAY_ENVIRONMENT_NAME,
    cloudWatchClient: alertCredentials ? new CloudWatchClient({ credentials: alertCredentials }) : null,
  })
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
