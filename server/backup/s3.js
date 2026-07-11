import { PutObjectCommand } from '@aws-sdk/client-s3'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'

import { canonicalJson } from './manifest.js'

export const RETENTION_DAYS = { daily: 30, monthly: 365, annual: 1095 }

export function tiersForBackupDay(backupDay) {
  const tiers = ['daily']
  if (backupDay.endsWith('-01')) tiers.push('monthly')
  if (backupDay.endsWith('-01-01')) tiers.push('annual')
  return tiers
}

function checksumBase64(hex) {
  return Buffer.from(hex, 'hex').toString('base64')
}

export async function uploadImmutableTier(options) {
  const prefix = `snapshots/${options.tier}/${options.backupDay}/${options.runId}`
  const retainUntil = new Date(options.now ?? Date.now())
  retainUntil.setUTCDate(retainUntil.getUTCDate() + RETENTION_DAYS[options.tier])
  const common = {
    Bucket: options.bucket,
    ServerSideEncryption: 'aws:kms',
    SSEKMSKeyId: options.s3KmsKeyId,
    ObjectLockMode: 'GOVERNANCE',
    ObjectLockRetainUntilDate: retainUntil,
  }
  const put = async (input) => {
    const command = new PutObjectCommand({ ...common, ...input })
    try {
      const response = await options.s3Client.send(command)
      if (input.ChecksumSHA256 && response.ChecksumSHA256 !== input.ChecksumSHA256) {
        throw new Error(`S3 checksum acknowledgement mismatch for ${input.Key}`)
      }
      return response
    } catch (error) {
      command.input.Body?.destroy?.()
      throw error
    }
  }

  await Promise.all([
    put({
      Key: `${prefix}/database.sqlite.enc`,
      Body: createReadStream(options.encrypted.database.path),
      ContentLength: options.encrypted.database.size,
      ChecksumSHA256: checksumBase64(options.encrypted.database.ciphertextSha256),
      ContentType: 'application/octet-stream',
    }),
    put({
      Key: `${prefix}/validation.enc`,
      Body: createReadStream(options.encrypted.report.path),
      ContentLength: options.encrypted.report.size,
      ChecksumSHA256: checksumBase64(options.encrypted.report.ciphertextSha256),
      ContentType: 'application/octet-stream',
    }),
  ])

  const manifest = Buffer.from(canonicalJson(options.encrypted.publicManifest))
  await put({
    Key: `${prefix}/manifest.json`,
    Body: manifest,
    ContentLength: manifest.length,
    ChecksumSHA256: checksumBase64(createHash('sha256').update(manifest).digest('hex')),
    ContentType: 'application/json',
  })

  const commit = Buffer.from(canonicalJson({ formatVersion: 1, runId: options.runId, tier: options.tier, backupDay: options.backupDay }))
  await put({
    Key: `${prefix}/COMMITTED.json`,
    Body: commit,
    ContentLength: commit.length,
    ChecksumSHA256: checksumBase64(createHash('sha256').update(commit).digest('hex')),
    ContentType: 'application/json',
  })
  return { prefix, retainUntil: retainUntil.toISOString() }
}
