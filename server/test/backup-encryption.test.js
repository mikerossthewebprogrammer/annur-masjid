import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDecipheriv, randomBytes } from 'node:crypto'

import { encryptBackupArtifacts } from '../backup/encryption.js'

test('encrypts SQLite and validation report with a fresh KMS data key and authenticated AAD', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'backup-encryption-'))
  const snapshotPath = join(directory, 'snapshot.sqlite')
  writeFileSync(snapshotPath, 'sensitive accounting database')
  const plaintextKey = randomBytes(32)
  const kmsCalls = []
  const kmsClient = { send: async (command) => {
    kmsCalls.push(command)
    return { Plaintext: Buffer.from(plaintextKey), CiphertextBlob: Buffer.from('wrapped-key') }
  } }
  const envelope = { formatVersion: 1, runId: 'run-1', tier: 'daily', backupDay: '2026-07-11' }

  try {
    const result = await encryptBackupArtifacts({
      snapshotPath,
      validationReport: { schemaVersion: 6, balance: 1250 },
      envelope,
      kmsClient,
      kmsKeyId: 'alias/backup',
      outputDirectory: directory,
    })

    assert.equal(kmsCalls.length, 1)
    assert.notEqual(readFileSync(result.database.path, 'utf8'), 'sensitive accounting database')
    assert.equal(JSON.stringify(result.publicManifest).includes('1250'), false)

    const decipher = createDecipheriv('aes-256-gcm', plaintextKey, Buffer.from(result.database.iv, 'base64'))
    decipher.setAAD(Buffer.from(result.aad))
    decipher.setAuthTag(Buffer.from(result.database.tag, 'base64'))
    const plaintext = Buffer.concat([decipher.update(readFileSync(result.database.path)), decipher.final()])
    assert.equal(plaintext.toString(), 'sensitive accounting database')

    const tampered = createDecipheriv('aes-256-gcm', plaintextKey, Buffer.from(result.database.iv, 'base64'))
    tampered.setAAD(Buffer.from(`${result.aad}x`))
    tampered.setAuthTag(Buffer.from(result.database.tag, 'base64'))
    assert.throws(() => Buffer.concat([tampered.update(readFileSync(result.database.path)), tampered.final()]))
  } finally {
    plaintextKey.fill(0)
    rmSync(directory, { recursive: true, force: true })
  }
})
