import test from 'node:test'
import assert from 'node:assert/strict'

import { createDatabase } from '../db.js'
import { acquireBackupLease, transitionBackupRun, createBackupScheduler } from '../backup/scheduler.js'

test('fenced lease permits one owner and rejects an expired owner finalization', () => {
  const database = createDatabase(':memory:', { seed: false })
  try {
    const first = acquireBackupLease(database, { ownerId: 'owner-a', backupDay: '2026-07-11', now: new Date('2026-07-11T01:00:00Z'), leaseMs: 1000 })
    assert.equal(first.acquired, true)
    assert.equal(acquireBackupLease(database, { ownerId: 'owner-b', backupDay: '2026-07-11', now: new Date('2026-07-11T01:00:00.500Z'), leaseMs: 1000 }).acquired, false)

    const second = acquireBackupLease(database, { ownerId: 'owner-b', backupDay: '2026-07-11', now: new Date('2026-07-11T01:00:02Z'), leaseMs: 1000 })
    assert.equal(second.acquired, true)
    assert.ok(second.fenceToken > first.fenceToken)
    assert.throws(() => transitionBackupRun(database, first, 'snapshot-created', new Date('2026-07-11T01:00:02.100Z')), /lost backup lease/)
  } finally {
    database.close()
  }
})

test('scheduler catches up a missing day but skips an already committed day', async () => {
  const database = createDatabase(':memory:', { seed: false })
  const calls = []
  const scheduler = createBackupScheduler({
    database,
    ownerId: 'scheduler',
    now: () => new Date('2026-07-11T03:00:00Z'),
    runBackup: async (lease) => {
      calls.push(lease.backupDay)
      transitionBackupRun(database, lease, 'committed', new Date('2026-07-11T03:00:01Z'))
    },
  })
  try {
    await scheduler.runDueBackup()
    await scheduler.runDueBackup()
    assert.deepEqual(calls, ['2026-07-11'])
  } finally {
    scheduler.stop()
    database.close()
  }
})
