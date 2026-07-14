import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const templatePath = new URL('../infra/aws/backup-stack.yaml', import.meta.url)
const workflowPath = new URL('../.github/workflows/deploy-production.yml', import.meta.url)

test('CloudFormation retains protected stores and keys with governance Object Lock', async () => {
  const template = await readFile(templatePath, 'utf8')
  for (const logicalId of ['SnapshotBucket', 'LitestreamBucket', 'SnapshotKmsKey', 'LitestreamKmsKey']) {
    const match = template.match(new RegExp(`^  ${logicalId}:[\\s\\S]*?(?=^  [A-Za-z][A-Za-z0-9]+:|^Outputs:)`, 'm'))
    assert.ok(match, `${logicalId} resource must exist`)
    const block = match[0]
    assert.match(block, /DeletionPolicy: Retain/)
    assert.match(block, /UpdateReplacePolicy: Retain/)
  }
  assert.equal((template.match(/ObjectLockEnabled: true/g) ?? []).length, 2)
  assert.equal((template.match(/ObjectLockEnabled: Enabled/g) ?? []).length, 2)
  assert.ok((template.match(/Mode: GOVERNANCE/g) ?? []).length >= 2)
  assert.ok((template.match(/Status: Enabled/g) ?? []).length >= 3)
  assert.ok((template.match(/BlockPublicAcls: true/g) ?? []).length >= 3)
})

test('snapshot writer has explicit no-read, no-decrypt, no-delete boundaries', async () => {
  const template = await readFile(templatePath, 'utf8')
  const start = template.indexOf('  SnapshotWriterUser:')
  const end = template.indexOf('\n  LitestreamUser:', start)
  const writer = template.slice(start, end)

  assert.match(writer, /Effect: Allow[\s\S]*s3:PutObject/)
  assert.match(writer, /Effect: Allow[\s\S]*s3:PutObjectRetention/)
  assert.match(writer, /Effect: Deny[\s\S]*s3:GetObject/)
  assert.match(writer, /s3:DeleteObject/)
  assert.match(writer, /s3:BypassGovernanceRetention/)
  assert.match(writer, /kms:Decrypt/)
  assert.match(writer, /kms:ScheduleKeyDeletion/)
  assert.doesNotMatch(writer, /Effect: Deny[\s\S]*s3:PutObjectRetention/)
})

test('template separates principals and includes external event and dead-man plumbing', async () => {
  const template = await readFile(templatePath, 'utf8')
  for (const logicalId of ['SnapshotWriterUser', 'LitestreamUser', 'AlertPublisherUser', 'ExternalVerifierRole', 'RecoveryRole']) {
    assert.match(template, new RegExp(`  ${logicalId}:`))
  }
  assert.match(template, /AWS::SNS::Topic/)
  assert.match(template, /AWS::CloudWatch::Alarm/)
  assert.match(template, /TreatMissingData: breaching/)
  assert.match(template, /AWS::CloudTrail::Trail/)
  assert.match(template, /Prefix: snapshots\/daily\//)
  assert.match(template, /Prefix: snapshots\/monthly\//)
  assert.match(template, /Prefix: snapshots\/annual\//)
})

test('alert publisher is isolated from backup data and infrastructure administration', async () => {
  const template = await readFile(templatePath, 'utf8')
  const start = template.indexOf('  AlertPublisherUser:')
  const end = template.indexOf('\n  DailySnapshotDeadManAlarm:', start)
  const publisher = template.slice(start, end)

  assert.match(publisher, /Effect: Allow[\s\S]*sns:Publish/)
  assert.match(publisher, /Effect: Allow[\s\S]*cloudwatch:PutMetricData/)
  assert.match(publisher, /cloudwatch:namespace: AnnurMasjid\/Backups/)
  assert.match(publisher, /UseTopicEncryptionOnlyThroughSns[\s\S]*kms:GenerateDataKey/)
  assert.match(publisher, /kms:ViaService/)
  assert.match(publisher, /kms:EncryptionContext:aws:sns:topicArn/)
  assert.match(publisher, /Effect: Deny[\s\S]*s3:\*/)
  assert.match(publisher, /sns:DeleteTopic/)

  const writerStart = template.indexOf('  SnapshotWriterUser:')
  const writerEnd = template.indexOf('\n  LitestreamUser:', writerStart)
  assert.doesNotMatch(template.slice(writerStart, writerEnd), /cloudwatch:PutMetricData/)
})

test('external verifier can inspect object metadata but cannot decrypt or mutate it', async () => {
  const template = await readFile(templatePath, 'utf8')
  const start = template.indexOf('  ExternalVerifierRole:')
  const end = template.indexOf('\n  RecoveryRole:', start)
  const verifier = template.slice(start, end)

  assert.match(verifier, /Effect: Allow[\s\S]*s3:GetObject/)
  assert.match(verifier, /Effect: Allow[\s\S]*s3:GetObjectRetention/)
  assert.match(verifier, /Effect: Deny[\s\S]*kms:Decrypt/)
  assert.match(verifier, /Effect: Deny[\s\S]*s3:PutObject/)
  assert.match(verifier, /Effect: Deny[\s\S]*s3:DeleteObject/)
})

test('production workflow gates a main-branch deploy and consumes its attestation first', async () => {
  const workflow = await readFile(workflowPath, 'utf8')
  assert.match(workflow, /push:\s*\n\s*branches:\s*\n\s*- main/)
  assert.match(workflow, /workflow_dispatch:/)
  assert.match(workflow, /environment: production/)
  assert.match(workflow, /concurrency:/)
  assert.match(workflow, /railway-backup-gate\.mjs create/)
  assert.match(workflow, /railway-backup-gate\.mjs verify[\s\S]*--consume/)
  assert.ok(workflow.indexOf('railway-backup-gate.mjs verify') < workflow.indexOf('railway up'))
  assert.match(workflow, /export RAILWAY_API_TOKEN="\$RAILWAY_TOKEN"[\s\S]*unset RAILWAY_TOKEN/)
  assert.doesNotMatch(workflow, /echo\s+.*RAILWAY_TOKEN/)
})
