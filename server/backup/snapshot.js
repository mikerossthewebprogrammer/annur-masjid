import { chmodSync, mkdtempSync, rmSync, statSync, statfsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { openDatabase } from '../database/open.js'
import { validateBackupDatabase } from './validate.js'
import { encryptBackupArtifacts } from './encryption.js'
import { publicEnvelope } from './manifest.js'
import { tiersForBackupDay, uploadImmutableTier } from './s3.js'
import { renewBackupLease, transitionBackupRun } from './scheduler.js'

export function availableBytes(path) {
  const stats = statfsSync(path)
  return Number(stats.bavail) * Number(stats.bsize)
}

export async function createVerifiedSnapshot(database, options = {}) {
  const tempRoot = resolve(options.tempRoot ?? tmpdir())
  const sourceSize = database.name && database.name !== ':memory:' ? statSync(database.name).size : 0
  const required = options.minimumFreeBytes ?? Math.max(sourceSize * 3, 64 * 1024 * 1024)
  if ((options.availableBytes ?? availableBytes)(tempRoot) < required) {
    const error = new Error('Insufficient temporary disk space for backup')
    error.code = 'backup_disk_space'
    throw error
  }

  const directory = mkdtempSync(join(tempRoot, 'masjid-backup-'))
  chmodSync(directory, 0o700)
  const path = join(directory, 'snapshot.sqlite')
  let complete = false
  try {
    await database.backup(path, options.backupOptions)
    chmodSync(path, 0o600)
    const snapshot = openDatabase(path, { readonly: true, fileMustExist: true, wal: false })
    try {
      const validation = validateBackupDatabase(snapshot)
      complete = true
      return {
        directory,
        path,
        validation,
        cleanup: () => rmSync(directory, { recursive: true, force: true }),
      }
    } finally {
      snapshot.close()
    }
  } finally {
    if (!complete) rmSync(directory, { recursive: true, force: true })
  }
}

export async function runBackupPipeline(options) {
  let snapshot = null
  let leaseFailure = null
  const leaseMs = options.leaseMs ?? 15 * 60_000
  const renewTimer = setInterval(() => {
    try {
      renewBackupLease(options.database, options.lease, new Date(), leaseMs)
    } catch (error) {
      leaseFailure = error
    }
  }, Math.max(1_000, Math.floor(leaseMs / 3)))
  renewTimer.unref?.()
  const assertLease = () => {
    if (leaseFailure) throw leaseFailure
  }
  try {
    snapshot = await createVerifiedSnapshot(options.database, {
      tempRoot: options.tempRoot,
      minimumFreeBytes: options.minimumFreeBytes,
    })
    assertLease()
    transitionBackupRun(options.database, options.lease, 'snapshot-created')
    transitionBackupRun(options.database, options.lease, 'validated')

    const encryptedTiers = []
    for (const tier of tiersForBackupDay(options.lease.backupDay)) {
      const prefix = `snapshots/${tier}/${options.lease.backupDay}/${options.lease.runId}`
      const envelope = publicEnvelope({
        runId: options.lease.runId,
        backupDay: options.lease.backupDay,
        tier,
        prefix,
      })
      const encrypted = await encryptBackupArtifacts({
        snapshotPath: snapshot.path,
        validationReport: snapshot.validation,
        envelope,
        kmsClient: options.kmsClient,
        kmsKeyId: options.kmsKeyId,
        outputDirectory: snapshot.directory,
      })
      encryptedTiers.push({ tier, prefix, encrypted })
    }
    transitionBackupRun(options.database, options.lease, 'encrypted')

    const uploaded = []
    for (const item of encryptedTiers) {
      assertLease()
      uploaded.push(await uploadImmutableTier({
        s3Client: options.s3Client,
        bucket: options.bucket,
        s3KmsKeyId: options.s3KmsKeyId,
        tier: item.tier,
        backupDay: options.lease.backupDay,
        runId: options.lease.runId,
        encrypted: item.encrypted,
        now: options.now?.(),
      }))
    }
    transitionBackupRun(options.database, options.lease, 'uploaded', new Date(), { artifactPrefix: uploaded[0]?.prefix })

    transitionBackupRun(options.database, options.lease, 'committed', new Date(), { artifactPrefix: uploaded[0]?.prefix })
    if (options.alerts) {
      const notifications = await Promise.allSettled([
        options.alerts.event('daily_snapshot_success', options.lease),
        options.alerts.snapshotAge(0, options.metricDimensions),
      ])
      for (const notification of notifications) {
        if (notification.status === 'rejected') options.onAlertError?.(notification.reason)
      }
    }
    return { runId: options.lease.runId, uploaded, validation: snapshot.validation }
  } catch (error) {
    if (options.alerts) {
      try {
        await options.alerts.event('daily_snapshot_failure', { ...options.lease, error })
      } catch {
        // Preserve the original pipeline failure; dead-man monitoring remains independent.
      }
    }
    throw error
  } finally {
    clearInterval(renewTimer)
    snapshot?.cleanup()
  }
}
