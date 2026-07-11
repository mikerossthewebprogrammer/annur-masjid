import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'

import { openDatabase } from '../database/open.js'
import { migrateDatabase } from '../database/migrate.js'
import { encryptBackupArtifacts } from '../backup/encryption.js'
import { publicEnvelope } from '../backup/manifest.js'
import { sanitizeRestoredDatabaseForCutover } from '../backup/reconcile.js'
import { assertSafeRestoreTarget, restoreCommittedBackup } from '../backup/restore.js'
import { uploadImmutableTier } from '../backup/s3.js'
import { validateBackupDatabase } from '../backup/validate.js'
import { parseRestoreArguments } from '../cli/restore.js'

const DATA_KEY = Buffer.alloc(32, 7)
const ENCRYPTED_DATA_KEY = Buffer.from('kms-wrapped-data-key')
const KMS_KEY_ID = 'arn:aws:kms:us-east-1:123456789012:key/snapshot-key'

function temporaryRoot(prefix) {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)))
}

async function bodyBuffer(body) {
  if (Buffer.isBuffer(body)) return body
  const chunks = []
  for await (const chunk of body) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

class FakeKmsClient {
  async send(command) {
    if (command.constructor.name === 'GenerateDataKeyCommand') {
      return { Plaintext: Buffer.from(DATA_KEY), CiphertextBlob: Buffer.from(ENCRYPTED_DATA_KEY) }
    }
    if (command.constructor.name === 'DecryptCommand') {
      assert.deepEqual(Buffer.from(command.input.CiphertextBlob), ENCRYPTED_DATA_KEY)
      assert.equal(command.input.KeyId, KMS_KEY_ID)
      return { Plaintext: Buffer.from(DATA_KEY), KeyId: KMS_KEY_ID }
    }
    throw new Error(`Unexpected KMS command: ${command.constructor.name}`)
  }
}

class FakeS3Client {
  constructor(objects = new Map()) {
    this.objects = objects
  }

  async send(command) {
    if (command.constructor.name === 'PutObjectCommand') {
      const value = await bodyBuffer(command.input.Body)
      this.objects.set(command.input.Key, value)
      return { ChecksumSHA256: command.input.ChecksumSHA256 }
    }
    if (command.constructor.name === 'GetObjectCommand') {
      const value = this.objects.get(command.input.Key)
      if (!value) {
        const error = new Error('NoSuchKey')
        error.name = 'NoSuchKey'
        throw error
      }
      return { Body: Readable.from(value), ContentLength: value.length }
    }
    throw new Error(`Unexpected S3 command: ${command.constructor.name}`)
  }
}

async function createCommittedFixture(root) {
  const sourcePath = join(root, 'source.sqlite')
  migrateDatabase(sourcePath, { allowCreate: true })
  const database = openDatabase(sourcePath, { fileMustExist: true })
  database.prepare('INSERT INTO users (username,password_hash,role,active,created_at) VALUES (?,?,?,?,?)')
    .run('restore-admin', 'hash', 'admin', 1, '2026-07-11T00:00:00.000Z')
  database.prepare('INSERT INTO transactions (id,date,type,category,description,party,amount,created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run('restore-marker', '2026-07-11', 'in', 'test', 'restore marker', 'fixture', 1250, '2026-07-11T00:00:00.000Z')
  const validation = validateBackupDatabase(database)
  database.close()

  const runId = '11111111-2222-4333-8444-555555555555'
  const backupDay = '2026-07-11'
  const tier = 'daily'
  const prefix = `snapshots/${tier}/${backupDay}/${runId}`
  const envelope = publicEnvelope({ runId, backupDay, tier, prefix })
  const encrypted = await encryptBackupArtifacts({
    snapshotPath: sourcePath,
    validationReport: validation,
    envelope,
    kmsClient: new FakeKmsClient(),
    kmsKeyId: KMS_KEY_ID,
    outputDirectory: root,
  })
  const s3Client = new FakeS3Client()
  await uploadImmutableTier({
    s3Client,
    bucket: 'snapshot-bucket',
    s3KmsKeyId: 's3-key',
    tier,
    backupDay,
    runId,
    encrypted,
    now: Date.parse('2026-07-11T01:00:00.000Z'),
  })
  return { sourcePath, prefix, s3Client, validation }
}

test('restores only a complete bound artifact into a new isolated file and reconciles it', async () => {
  const root = temporaryRoot('masjid-restore-test-')
  chmodSync(root, 0o700)
  const fixture = await createCommittedFixture(root)
  const target = join(root, 'restored.sqlite')

  const result = await restoreCommittedBackup({
    bucket: 'snapshot-bucket',
    prefix: fixture.prefix,
    targetPath: target,
    livePath: join(root, 'live.sqlite'),
    expectedKmsKeyId: KMS_KEY_ID,
    s3Client: fixture.s3Client,
    kmsClient: new FakeKmsClient(),
  })

  assert.equal(result.targetPath, target)
  assert.deepEqual(result.sourceReport.counts, fixture.validation.counts)
  assert.equal(result.validation.accounting.balance, 1250)
  const restored = openDatabase(target, { readonly: true, fileMustExist: true, wal: false })
  assert.equal(restored.prepare('SELECT description FROM transactions WHERE id=?').get('restore-marker').description, 'restore marker')
  restored.close()
})

test('fails closed when commit, manifest context, ciphertext, or authentication tag is tampered', async () => {
  const cases = [
    ['missing commit', (fixture) => fixture.s3Client.objects.delete(`${fixture.prefix}/COMMITTED.json`)],
    ['manifest prefix', (fixture) => {
      const key = `${fixture.prefix}/manifest.json`
      const manifest = JSON.parse(fixture.s3Client.objects.get(key).toString())
      manifest.prefix = 'snapshots/daily/2026-07-11/other'
      fixture.s3Client.objects.set(key, Buffer.from(JSON.stringify(manifest)))
    }],
    ['database ciphertext', (fixture) => {
      const key = `${fixture.prefix}/database.sqlite.enc`
      const value = Buffer.from(fixture.s3Client.objects.get(key))
      value[0] ^= 0xff
      fixture.s3Client.objects.set(key, value)
    }],
    ['validation report ciphertext', (fixture) => {
      const key = `${fixture.prefix}/validation.enc`
      const value = Buffer.from(fixture.s3Client.objects.get(key))
      value[0] ^= 0xff
      fixture.s3Client.objects.set(key, value)
    }],
    ['database tag', (fixture) => {
      const key = `${fixture.prefix}/manifest.json`
      const manifest = JSON.parse(fixture.s3Client.objects.get(key).toString())
      manifest.database.tag = Buffer.alloc(16, 9).toString('base64')
      fixture.s3Client.objects.set(key, Buffer.from(JSON.stringify(manifest)))
    }],
  ]

  for (const [name, tamper] of cases) {
    const root = temporaryRoot('masjid-restore-tamper-')
    const fixture = await createCommittedFixture(root)
    tamper(fixture)
    await assert.rejects(
      restoreCommittedBackup({
        bucket: 'snapshot-bucket',
        prefix: fixture.prefix,
        targetPath: join(root, `${name.replaceAll(' ', '-')}.sqlite`),
        livePath: join(root, 'live.sqlite'),
        expectedKmsKeyId: KMS_KEY_ID,
        s3Client: fixture.s3Client,
        kmsClient: new FakeKmsClient(),
      }),
      /commit|manifest|checksum|authenticate|authentication/i,
      name,
    )
  }
})

test('restore CLI requires explicit safe inputs and has no force path', () => {
  assert.throws(() => parseRestoreArguments(['--force']), /intentionally unsupported/)
  assert.throws(() => parseRestoreArguments(['--bucket', 'bucket']), /--prefix is required/)
  const parsed = parseRestoreArguments([
    '--bucket', 'bucket',
    '--prefix', 'snapshots/daily/2026-07-11/run-id',
    '--target', '/private/tmp/recovered.sqlite',
    '--kms-key-id', KMS_KEY_ID,
    '--max-database-bytes', '1048576',
  ])
  assert.equal(parsed.maxDatabaseBytes, 1048576)
})

test('refuses /data, the live path, existing targets, and symlinked parents', () => {
  const root = temporaryRoot('masjid-restore-paths-')
  const livePath = join(root, 'live.sqlite')
  copyFileSync(new URL('../data.sqlite', import.meta.url), livePath)
  const existing = join(root, 'existing.sqlite')
  copyFileSync(livePath, existing)
  const realDirectory = join(root, 'real')
  const linkedDirectory = join(root, 'linked')
  mkdirSync(realDirectory)
  symlinkSync(realDirectory, linkedDirectory)

  assert.throws(() => assertSafeRestoreTarget('/data/recovered.sqlite', { livePath }), /\/data/)
  assert.throws(() => assertSafeRestoreTarget(livePath, { livePath }), /live database/)
  assert.throws(() => assertSafeRestoreTarget(existing, { livePath }), /already exists/)
  assert.throws(() => assertSafeRestoreTarget(join(linkedDirectory, 'restore.sqlite'), { livePath }), /symlink/)
})

test('cutover sanitation mutates only a disposable copy and clears recoverable security state', async () => {
  const root = temporaryRoot('masjid-cutover-test-')
  const fixture = await createCommittedFixture(root)
  const disposablePath = join(root, 'disposable.sqlite')
  copyFileSync(fixture.sourcePath, disposablePath)
  const before = readFileSync(fixture.sourcePath)
  const database = openDatabase(disposablePath, { fileMustExist: true, wal: false })
  database.exec(`
    INSERT INTO sessions
      (id,token_hash,csrf_hash,user_id,auth_epoch,created_at,last_seen_at,idle_expires_at,absolute_expires_at)
    VALUES
      ('session-1','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
       'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
       1,0,'2026-07-11T00:00:00.000Z','2026-07-11T00:00:00.000Z',
       '2026-07-11T00:30:00.000Z','2026-07-11T12:00:00.000Z');
    INSERT INTO auth_challenges
      (id,token_hash,user_id,purpose,attempts,created_at,expires_at)
    VALUES
      ('challenge-1','cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',1,'login',0,
       '2026-07-11T00:00:00.000Z','2026-07-11T00:10:00.000Z');
    INSERT INTO backup_runs
      (run_id,backup_day,owner_id,fence_token,stage,lease_expires_at,started_at,updated_at)
    VALUES ('active-run','2026-07-11','owner',99,'leased','2099-01-01T00:00:00.000Z','2026-07-11T00:00:00.000Z','2026-07-11T00:00:00.000Z');
  `)

  const result = sanitizeRestoredDatabaseForCutover(database, { now: '2026-07-11T02:00:00.000Z' })
  assert.equal(result.cleared.sessions, 1)
  assert.equal(result.cleared.auth_challenges, 1)
  assert.equal(result.interruptedBackupRuns, 1)
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM sessions').get().count, 0)
  assert.equal(database.prepare("SELECT stage FROM backup_runs WHERE run_id='active-run'").get().stage, 'failed')
  assert.ok(database.prepare("SELECT value FROM settings WHERE key='global_auth_epoch'").get().value)
  database.close()

  assert.deepEqual(readFileSync(fixture.sourcePath), before)
  assert.equal(existsSync(`${fixture.sourcePath}-wal`), false)
})
