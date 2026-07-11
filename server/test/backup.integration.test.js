import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'

import { createDatabase } from '../db.js'
import { createVerifiedSnapshot } from '../backup/snapshot.js'
import { runBackupPipeline } from '../backup/snapshot.js'
import { validateBackupDatabase } from '../backup/validate.js'
import { acquireBackupLease } from '../backup/scheduler.js'

test('online backup remains valid while the live database continues writing', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'online-backup-'))
  const livePath = join(directory, 'live.sqlite')
  const database = createDatabase(livePath, { seed: false })
  try {
    database.prepare("INSERT INTO users (username,password_hash,role,active,created_at) VALUES ('admin','x','admin',1,?)").run(new Date().toISOString())
    let wroteDuringBackup = false
    const result = await createVerifiedSnapshot(database, {
      tempRoot: directory,
      minimumFreeBytes: 1,
      backupOptions: { progress() {
        if (!wroteDuringBackup) {
          database.prepare("INSERT INTO settings (key,value) VALUES ('during_backup','true')").run()
          wroteDuringBackup = true
        }
        return 1
      } },
    })
    database.prepare("INSERT INTO settings (key,value) VALUES ('after_backup','true')").run()
    assert.equal(result.validation.integrity, 'ok')
    assert.equal(result.validation.foreignKeyViolations, 0)
    assert.equal(wroteDuringBackup, true)
    assert.equal(existsSync(result.path), true)
    result.cleanup()
    assert.deepEqual(readdirSync(directory).sort(), ['live.sqlite', 'live.sqlite-shm', 'live.sqlite-wal'].sort())
  } finally {
    database.close()
    rmSync(directory, { recursive: true, force: true })
  }
})

test('upload failure leaves no plaintext or ciphertext in the temporary workspace', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'backup-upload-failure-'))
  const database = createDatabase(':memory:', { seed: false })
  const lease = acquireBackupLease(database, { ownerId: 'test', backupDay: '2026-07-11' })
  const kmsClient = { send: async () => ({ Plaintext: randomBytes(32), CiphertextBlob: Buffer.from('wrapped') }) }
  const s3Client = { send: async (command) => {
    if (command.input.Body?.pipe) {
      command.input.Body.resume()
      await new Promise((resolve, reject) => command.input.Body.once('end', resolve).once('error', reject))
    }
    throw Object.assign(new Error('upload unavailable'), { code: 's3_unavailable' })
  } }
  try {
    await assert.rejects(() => runBackupPipeline({
      database,
      lease,
      kmsClient,
      s3Client,
      kmsKeyId: 'alias/client',
      s3KmsKeyId: 'alias/s3',
      bucket: 'immutable-test',
      tempRoot: directory,
      minimumFreeBytes: 1,
    }), /upload unavailable/)
    assert.deepEqual(readdirSync(directory), [])
  } finally {
    database.close()
    rmSync(directory, { recursive: true, force: true })
  }
})

test('immutable upload uses only PutObject with retention and publishes commit last', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'backup-upload-success-'))
  const database = createDatabase(':memory:', { seed: false })
  const lease = acquireBackupLease(database, { ownerId: 'test', backupDay: '2026-07-11' })
  const commands = []
  const kmsClient = { send: async () => ({ Plaintext: randomBytes(32), CiphertextBlob: Buffer.from('wrapped') }) }
  const s3Client = { send: async (command) => {
    commands.push(command)
    if (command.input.Body?.pipe) {
      command.input.Body.resume()
      await new Promise((resolve, reject) => command.input.Body.once('end', resolve).once('error', reject))
    }
    return { ChecksumSHA256: command.input.ChecksumSHA256 }
  } }
  try {
    await runBackupPipeline({
      database,
      lease,
      kmsClient,
      s3Client,
      kmsKeyId: 'alias/client',
      s3KmsKeyId: 'alias/s3',
      bucket: 'immutable-test',
      tempRoot: directory,
      minimumFreeBytes: 1,
    })
    assert.equal(commands.length, 4)
    assert.ok(commands.every((command) => command.constructor.name === 'PutObjectCommand'))
    assert.ok(commands.every((command) => command.input.ObjectLockMode === 'GOVERNANCE'))
    assert.match(commands.at(-1).input.Key, /COMMITTED\.json$/)
    assert.equal(database.prepare('SELECT stage FROM backup_runs WHERE run_id=?').get(lease.runId).stage, 'committed')
  } finally {
    database.close()
    rmSync(directory, { recursive: true, force: true })
  }
})

test('checksum acknowledgement mismatch fails before a run is committed', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'backup-checksum-failure-'))
  const database = createDatabase(':memory:', { seed: false })
  const lease = acquireBackupLease(database, { ownerId: 'test', backupDay: '2026-07-11' })
  const kmsClient = { send: async () => ({ Plaintext: randomBytes(32), CiphertextBlob: Buffer.from('wrapped') }) }
  const s3Client = { send: async (command) => {
    if (command.input.Body?.pipe) {
      command.input.Body.resume()
      await new Promise((resolve, reject) => command.input.Body.once('end', resolve).once('error', reject))
    }
    return { ChecksumSHA256: 'wrong-checksum' }
  } }
  try {
    await assert.rejects(() => runBackupPipeline({
      database,
      lease,
      kmsClient,
      s3Client,
      kmsKeyId: 'alias/client',
      s3KmsKeyId: 'alias/s3',
      bucket: 'immutable-test',
      tempRoot: directory,
      minimumFreeBytes: 1,
    }), /checksum acknowledgement mismatch/)
    assert.notEqual(database.prepare('SELECT stage FROM backup_runs WHERE run_id=?').get(lease.runId).stage, 'committed')
  } finally {
    database.close()
    rmSync(directory, { recursive: true, force: true })
  }
})

test('business validation rejects allocation and payment-ledger mismatches', () => {
  const database = createDatabase(':memory:', { seed: false })
  try {
    database.pragma('foreign_keys = OFF')
    database.exec(`
      INSERT INTO users (id,username,password_hash,role,active,created_at) VALUES (1,'admin','x','admin',1,'2026-01-01');
      INSERT INTO families (id,code,name,contribution_amount,start_date,created_at) VALUES (1,'F001','Family',100,'2026-01-01','2026-01-01');
      INSERT INTO contribution_payments (id,family_id,payment_date,amount,received_by,ledger_transaction_id,created_at) VALUES ('p1',1,'2026-01-01',100,1,'t1','2026-01-01');
      INSERT INTO payment_allocations (payment_id,period_key,amount) VALUES ('p1','2026-01',50);
      INSERT INTO transactions (id,date,type,category,description,party,amount,created_at,source_type,family_id,payment_id) VALUES ('t1','2026-01-01','in','Fee','Fee','Family',90,'2026-01-01','family_contribution',1,'p1');
    `)
    assert.throws(() => validateBackupDatabase(database), /allocation total|ledger mismatch/)
  } finally {
    database.close()
  }
})
