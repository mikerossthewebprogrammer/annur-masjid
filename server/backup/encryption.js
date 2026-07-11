import { GenerateDataKeyCommand } from '@aws-sdk/client-kms'
import { createCipheriv, createHash, randomBytes } from 'node:crypto'
import { createReadStream, createWriteStream, chmodSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { join } from 'node:path'

import { canonicalJson } from './manifest.js'

async function encryptFile(source, destination, key, aad) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(aad)
  const plaintextHash = createHash('sha256')
  const ciphertextHash = createHash('sha256')
  const output = createWriteStream(destination, { mode: 0o600 })
  let size = 0
  try {
    for await (const chunk of createReadStream(source)) {
      plaintextHash.update(chunk)
      const encrypted = cipher.update(chunk)
      ciphertextHash.update(encrypted)
      size += encrypted.length
      if (!output.write(encrypted)) await once(output, 'drain')
    }
    const final = cipher.final()
    ciphertextHash.update(final)
    size += final.length
    output.end(final)
    await once(output, 'finish')
  } catch (error) {
    output.destroy()
    throw error
  }
  return {
    path: destination,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    plaintextSha256: plaintextHash.digest('hex'),
    ciphertextSha256: ciphertextHash.digest('hex'),
    size,
  }
}

function encryptBuffer(value, destination, key, aad) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(aad)
  const plaintext = Buffer.from(value)
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()])
  writeFileSync(destination, ciphertext, { mode: 0o600 })
  chmodSync(destination, 0o600)
  return {
    path: destination,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertextSha256: createHash('sha256').update(ciphertext).digest('hex'),
    size: ciphertext.length,
  }
}

export async function encryptBackupArtifacts(options) {
  const aad = canonicalJson(options.envelope)
  const context = {
    application: 'annur-masjid',
    runId: options.envelope.runId,
    tier: options.envelope.tier,
    backupDay: options.envelope.backupDay,
  }
  const generated = await options.kmsClient.send(new GenerateDataKeyCommand({
    KeyId: options.kmsKeyId,
    KeySpec: 'AES_256',
    EncryptionContext: context,
  }))
  if (!generated.Plaintext || !generated.CiphertextBlob) throw new Error('KMS did not return a complete data key')
  const key = Buffer.from(generated.Plaintext)
  try {
    const database = await encryptFile(
      options.snapshotPath,
      join(options.outputDirectory, `${options.envelope.tier}.sqlite.enc`),
      key,
      Buffer.from(aad),
    )
    const reportJson = canonicalJson(options.validationReport)
    const report = encryptBuffer(
      reportJson,
      join(options.outputDirectory, `${options.envelope.tier}.validation.enc`),
      key,
      Buffer.from(aad),
    )
    const publicManifest = {
      ...options.envelope,
      kmsKeyId: options.kmsKeyId,
      kmsEncryptionContext: context,
      encryptedDataKey: Buffer.from(generated.CiphertextBlob).toString('base64'),
      database: {
        iv: database.iv,
        tag: database.tag,
        ciphertextSha256: database.ciphertextSha256,
        size: database.size,
      },
      encryptedValidationReport: {
        iv: report.iv,
        tag: report.tag,
        ciphertextSha256: report.ciphertextSha256,
        size: report.size,
      },
    }
    return { aad, database, report, publicManifest }
  } finally {
    key.fill(0)
    if (generated.Plaintext instanceof Uint8Array) generated.Plaintext.fill(0)
  }
}
