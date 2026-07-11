import { DecryptCommand } from '@aws-sdk/client-kms'
import { GetObjectCommand } from '@aws-sdk/client-s3'
import { createDecipheriv, createHash } from 'node:crypto'
import { createWriteStream, existsSync, lstatSync, realpathSync } from 'node:fs'
import { chmod, link, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { once } from 'node:events'
import { dirname, join, resolve } from 'node:path'

import { openDatabase, isPathWithin } from '../database/open.js'
import { canonicalJson, publicEnvelope } from './manifest.js'
import { reconcileValidationReports } from './reconcile.js'
import { validateBackupDatabase } from './validate.js'

const MAX_CONTROL_OBJECT_BYTES = 5 * 1024 * 1024
const DEFAULT_MAX_DATABASE_BYTES = 20 * 1024 * 1024 * 1024

function invariant(condition, message) {
  if (!condition) throw new Error(`Restore rejected: ${message}`)
}

function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value
}

function parsePrefix(prefix) {
  invariant(typeof prefix === 'string' && !prefix.endsWith('/') && !prefix.includes('..'), 'artifact prefix is invalid')
  const match = /^snapshots\/(daily|monthly|annual)\/(\d{4}-\d{2}-\d{2})\/([A-Za-z0-9-]{8,128})$/.exec(prefix)
  invariant(match && validDate(match[2]), 'artifact prefix is invalid')
  return { tier: match[1], backupDay: match[2], runId: match[3], prefix }
}

function decodeBase64(value, name, expectedLength) {
  invariant(typeof value === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(value), `${name} is not valid base64`)
  const buffer = Buffer.from(value, 'base64')
  if (expectedLength != null) invariant(buffer.length === expectedLength, `${name} has an invalid length`)
  return buffer
}

function validateArtifactDescriptor(value, name, maxBytes) {
  invariant(value && typeof value === 'object', `${name} descriptor is missing`)
  invariant(Number.isSafeInteger(value.size) && value.size >= 0 && value.size <= maxBytes, `${name} size is invalid`)
  invariant(/^[a-f0-9]{64}$/.test(value.ciphertextSha256 ?? ''), `${name} checksum is invalid`)
  decodeBase64(value.iv, `${name} IV`, 12)
  decodeBase64(value.tag, `${name} authentication tag`, 16)
}

function validateManifest(manifest, expected, options) {
  invariant(manifest && typeof manifest === 'object' && !Array.isArray(manifest), 'manifest is invalid')
  const envelope = publicEnvelope(expected)
  for (const [key, value] of Object.entries(envelope)) {
    invariant(manifest[key] === value, `manifest ${key} does not match the requested artifact`)
  }
  invariant(manifest.algorithm === 'AES-256-GCM', 'manifest encryption algorithm is unsupported')
  invariant(manifest.kmsKeyId === options.expectedKmsKeyId, 'manifest KMS key is not the configured recovery key')
  const expectedContext = {
    application: 'annur-masjid',
    runId: expected.runId,
    tier: expected.tier,
    backupDay: expected.backupDay,
  }
  invariant(
    canonicalJson(manifest.kmsEncryptionContext) === canonicalJson(expectedContext),
    'manifest KMS encryption context is invalid',
  )
  const encryptedDataKey = decodeBase64(manifest.encryptedDataKey, 'encrypted data key')
  invariant(encryptedDataKey.length > 0 && encryptedDataKey.length <= 16 * 1024, 'encrypted data key has an invalid length')
  validateArtifactDescriptor(manifest.database, 'database', options.maxDatabaseBytes)
  validateArtifactDescriptor(manifest.encryptedValidationReport, 'validation report', MAX_CONTROL_OBJECT_BYTES)
  return { envelope, expectedContext, encryptedDataKey }
}

async function getObject(options, key) {
  try {
    return await options.s3Client.send(new GetObjectCommand({
      Bucket: options.bucket,
      Key: key,
      ChecksumMode: 'ENABLED',
    }))
  } catch {
    throw new Error(`Restore rejected: required committed artifact is missing: ${key}`)
  }
}

async function readBoundedBody(response, maximumBytes, name) {
  invariant(response.Body, `${name} body is missing`)
  if (response.ContentLength != null) invariant(response.ContentLength <= maximumBytes, `${name} exceeds its size limit`)
  const chunks = []
  let size = 0
  for await (const chunk of response.Body) {
    const value = Buffer.from(chunk)
    size += value.length
    invariant(size <= maximumBytes, `${name} exceeds its size limit`)
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}

function assertCommit(commit, expected) {
  const required = {
    formatVersion: 1,
    runId: expected.runId,
    tier: expected.tier,
    backupDay: expected.backupDay,
  }
  invariant(canonicalJson(commit) === canonicalJson(required), 'commit marker does not bind the requested artifact')
}

function verifyCiphertext(response, descriptor, size, digest, name) {
  invariant(size === descriptor.size, `${name} ciphertext size does not match the manifest`)
  invariant(digest === descriptor.ciphertextSha256, `${name} ciphertext checksum does not match the manifest`)
  if (response.ChecksumSHA256) {
    const expected = Buffer.from(descriptor.ciphertextSha256, 'hex').toString('base64')
    invariant(response.ChecksumSHA256 === expected, `${name} S3 checksum does not match the manifest`)
  }
}

async function decryptBodyToBuffer(response, descriptor, key, aad, name) {
  invariant(response.Body, `${name} body is missing`)
  const decipher = createDecipheriv('aes-256-gcm', key, decodeBase64(descriptor.iv, `${name} IV`, 12))
  decipher.setAAD(aad)
  decipher.setAuthTag(decodeBase64(descriptor.tag, `${name} authentication tag`, 16))
  const hash = createHash('sha256')
  const chunks = []
  let size = 0
  try {
    for await (const chunk of response.Body) {
      const value = Buffer.from(chunk)
      size += value.length
      invariant(size <= descriptor.size, `${name} ciphertext exceeds the manifest size`)
      hash.update(value)
      chunks.push(decipher.update(value))
    }
    chunks.push(decipher.final())
  } catch (error) {
    if (error.message?.startsWith('Restore rejected:')) throw error
    throw new Error(`Restore rejected: ${name} authentication failed`)
  }
  verifyCiphertext(response, descriptor, size, hash.digest('hex'), name)
  const plaintext = Buffer.concat(chunks)
  invariant(plaintext.length <= MAX_CONTROL_OBJECT_BYTES, `${name} plaintext exceeds its size limit`)
  return plaintext
}

async function decryptBodyToFile(response, descriptor, key, aad, destination) {
  invariant(response.Body, 'database body is missing')
  const decipher = createDecipheriv('aes-256-gcm', key, decodeBase64(descriptor.iv, 'database IV', 12))
  decipher.setAAD(aad)
  decipher.setAuthTag(decodeBase64(descriptor.tag, 'database authentication tag', 16))
  const hash = createHash('sha256')
  const output = createWriteStream(destination, { flags: 'wx', mode: 0o600 })
  let size = 0
  try {
    for await (const chunk of response.Body) {
      const value = Buffer.from(chunk)
      size += value.length
      invariant(size <= descriptor.size, 'database ciphertext exceeds the manifest size')
      hash.update(value)
      const plaintext = decipher.update(value)
      if (!output.write(plaintext)) await once(output, 'drain')
    }
    const final = decipher.final()
    output.end(final)
    await once(output, 'finish')
  } catch (error) {
    output.destroy()
    if (error.message?.startsWith('Restore rejected:')) throw error
    throw new Error('Restore rejected: database authentication failed')
  }
  verifyCiphertext(response, descriptor, size, hash.digest('hex'), 'database')
}

export function assertSafeRestoreTarget(targetPath, options = {}) {
  invariant(typeof targetPath === 'string' && targetPath.length > 0, 'target path is required')
  const target = resolve(targetPath)
  const livePath = options.livePath ? resolve(options.livePath) : null
  invariant(!isPathWithin(target, '/data'), 'target must be outside /data')
  invariant(!livePath || target !== livePath, 'target must not be the live database path')
  if (existsSync(target)) {
    invariant(!lstatSync(target).isSymbolicLink(), 'target must not be a symlink')
    throw new Error('Restore rejected: target already exists')
  }
  const parent = dirname(target)
  invariant(existsSync(parent), 'target parent directory does not exist')
  const parentStats = lstatSync(parent)
  invariant(parentStats.isDirectory() && !parentStats.isSymbolicLink(), 'target parent must be a real directory, not a symlink')
  invariant(realpathSync(parent) === resolve(parent), 'target parent path contains a symlink')
  return { target, parent }
}

export async function restoreCommittedBackup(options) {
  invariant(options.bucket, 'snapshot bucket is required')
  invariant(options.expectedKmsKeyId, 'expected KMS key is required')
  invariant(options.s3Client && options.kmsClient, 'separate-role S3 and KMS clients are required')
  const target = assertSafeRestoreTarget(options.targetPath, { livePath: options.livePath })
  const expected = parsePrefix(options.prefix)
  const maxDatabaseBytes = options.maxDatabaseBytes ?? DEFAULT_MAX_DATABASE_BYTES
  const temporaryDirectory = await mkdtemp(join(target.parent, '.masjid-restore-'))
  await chmod(temporaryDirectory, 0o700)
  const temporaryDatabase = join(temporaryDirectory, 'restored.sqlite')
  let published = false
  let targetCreated = false

  try {
    const commitResponse = await getObject(options, `${expected.prefix}/COMMITTED.json`)
    const commitBytes = await readBoundedBody(commitResponse, 64 * 1024, 'commit marker')
    let commit
    try {
      commit = JSON.parse(commitBytes.toString('utf8'))
    } catch {
      throw new Error('Restore rejected: commit marker is invalid JSON')
    }
    assertCommit(commit, expected)

    const manifestResponse = await getObject(options, `${expected.prefix}/manifest.json`)
    const manifestBytes = await readBoundedBody(manifestResponse, MAX_CONTROL_OBJECT_BYTES, 'manifest')
    let manifest
    try {
      manifest = JSON.parse(manifestBytes.toString('utf8'))
    } catch {
      throw new Error('Restore rejected: manifest is invalid JSON')
    }
    const binding = validateManifest(manifest, expected, { expectedKmsKeyId: options.expectedKmsKeyId, maxDatabaseBytes })
    const aad = Buffer.from(canonicalJson(binding.envelope))

    const decryptedKey = await options.kmsClient.send(new DecryptCommand({
      CiphertextBlob: binding.encryptedDataKey,
      KeyId: options.expectedKmsKeyId,
      EncryptionContext: binding.expectedContext,
    }))
    invariant(decryptedKey.Plaintext, 'KMS did not return a plaintext data key')
    const key = Buffer.from(decryptedKey.Plaintext)
    invariant(key.length === 32, 'KMS plaintext data key has an invalid length')
    try {
      const reportResponse = await getObject(options, `${expected.prefix}/validation.enc`)
      const reportBytes = await decryptBodyToBuffer(
        reportResponse,
        manifest.encryptedValidationReport,
        key,
        aad,
        'validation report',
      )
      let sourceReport
      try {
        sourceReport = JSON.parse(reportBytes.toString('utf8'))
      } catch {
        throw new Error('Restore rejected: decrypted validation report is invalid JSON')
      }

      const databaseResponse = await getObject(options, `${expected.prefix}/database.sqlite.enc`)
      await decryptBodyToFile(databaseResponse, manifest.database, key, aad, temporaryDatabase)
      const database = openDatabase(temporaryDatabase, { readonly: true, fileMustExist: true, wal: false })
      let validation
      try {
        validation = validateBackupDatabase(database)
      } finally {
        database.close()
      }
      reconcileValidationReports(validation, sourceReport)

      invariant(!existsSync(target.target), 'target appeared during restore; refusing overwrite')
      await link(temporaryDatabase, target.target)
      targetCreated = true
      await chmod(target.target, 0o600)
      published = true
      return {
        formatVersion: 1,
        bucket: options.bucket,
        prefix: expected.prefix,
        targetPath: target.target,
        recoveryPoint: expected.backupDay,
        sourceReport,
        validation,
      }
    } finally {
      key.fill(0)
      if (decryptedKey.Plaintext instanceof Uint8Array) decryptedKey.Plaintext.fill(0)
    }
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true })
    if (!published && targetCreated) await rm(target.target, { force: true })
  }
}
