# Backup and security operations runbook

This is the production operating contract for the accounting-security release. It complements the focused [Railway backup gate](./railway-backups.md), [SQLite restore procedure](./sqlite-restore.md), [incident procedure](./incident-recovery.md), and [quarterly drill checklist](./quarterly-restore-checklist.md).

## Go-live blockers

Production acceptance must stop until every item below has a named value and independent evidence. Do not invent placeholders or silently assign the application developer.

| Required input | Status | Required evidence |
|---|---|---|
| External alert destination and escalation path | **UNRESOLVED — GO-LIVE BLOCKER** | Test failure event plus missing-heartbeat alert received outside Railway |
| Primary recovery custodian | **UNRESOLVED — GO-LIVE BLOCKER** | Named person, role-assumption test, runbook access, acknowledgement deadline |
| Backup recovery custodian | **UNRESOLVED — GO-LIVE BLOCKER** | Different named person where practical, role-assumption test, escalation acceptance |
| Cookie-session/MFA maintenance window | **UNRESOLVED — GO-LIVE BLOCKER** | Approved date/time, user notice, rollback owner, two recovery-capable administrators |
| Secret rotation dates and owners | **UNRESOLVED — GO-LIVE BLOCKER** | Inventory with last/next rotation dates and owner for each purpose-specific secret |
| Annual retention period and Compliance-mode approval | **UNRESOLVED — GO-LIVE BLOCKER for Compliance mode** | Written retention decision; successful restore drill before any irreversible change |

## Recovery layers

1. Railway daily, weekly, and monthly volume backups provide fast same-project recovery.
2. Client-encrypted SQLite snapshots in the immutable snapshot bucket provide independent disaster recovery.
3. Litestream provides low-RPO latest/timestamp recovery only after its soak and timestamp-restore gate is signed off.

None replaces the others. The live database must remain `/data/data.sqlite` on the `annur-masjid-volume` mounted at `/data`, with one Railway replica and no overlapping production mutation.

## Ownership and escalation

Complete this table before go-live and store the signed copy outside the application database.

| Responsibility | Primary | Backup | Acknowledge within | Escalate to |
|---|---|---|---|---|
| Railway volume and deployment gate | **UNRESOLVED** | **UNRESOLVED** | **UNRESOLVED** | **UNRESOLVED** |
| AWS KMS/S3 and Object Lock | **UNRESOLVED** | **UNRESOLVED** | **UNRESOLVED** | **UNRESOLVED** |
| Daily snapshot/dead-man alerts | **UNRESOLVED** | **UNRESOLVED** | **UNRESOLVED** | **UNRESOLVED** |
| Litestream lag, if enabled | **UNRESOLVED** | **UNRESOLVED** | **UNRESOLVED** | **UNRESOLVED** |
| Authentication/MFA incident | **UNRESOLVED** | **UNRESOLVED** | **UNRESOLVED** | **UNRESOLVED** |
| Quarterly restore drill | **UNRESOLVED** | **UNRESOLVED** | **UNRESOLVED** | **UNRESOLVED** |
| Live recovery cutover approval | Two distinct approvers required | — | **UNRESOLVED** | **UNRESOLVED** |

## Stop/go promotion gates

Promote in this order. Freeze unrelated production deployments during each observation window.

1. **Runtime gate:** Node is pinned, runtime SQLite is at least 3.51.3, production preflight fails closed, and all tests/builds pass.
2. **Infrastructure gate:** exact Railway volume identity is recorded; all three native schedules are visible; S3/KMS policies prove snapshot runtime cannot read, decrypt, delete, or bypass retention.
3. **Snapshot gate:** seven consecutive daily committed snapshots, external failure injection, missing-heartbeat alert, and one isolated encrypted-snapshot restore succeed.
4. **Litestream gate:** only if enabled, complete a soak plus latest and timestamp restores within the five-minute RPO target.
5. **Session gate:** rehearse cookie/CSRF cutover and PWA refresh; verify two recovery-capable administrators before rejecting legacy bearer sessions.
6. **Password gate:** retain a rollback artifact that reads bcrypt and Argon2id before any Argon2id write.
7. **MFA gate:** enroll every active administrator and verify recovery material; require two recovery-capable administrators before enforcement.
8. **CSP gate:** review report-only violations before enforcement.

Any failed gate is a **stop**. Record the failure, owner, deadline, and rollback in [operational-handoff-evidence.md](./operational-handoff-evidence.md).

## Routine operations

- Review daily snapshot success and `DailySnapshotAgeSeconds`; missing success must alert independently of the app.
- Review Litestream lag only after that recovery path is enabled and proven.
- Review volume and temporary-storage headroom before backups or imports. Railway manual backups require used capacity at or below 50%.
- Require a completed, matching Railway backup attestation before deploy, migration, or import.
- Review CloudTrail and security events without placing credentials, personal data, or financial values in alerts.
- Run the quarterly checklist and destroy decrypted drill artifacts by the recorded deadline.

Starting objectives are daily-snapshot RPO no more than 24 hours, Litestream RPO no more than 5 minutes when enabled, and recovery RTO no more than 2 hours. Replace assumptions with measured drill results; a miss stops promotion and creates a remediation owner/deadline.

## Rollback principles

- Roll back one layer at a time and preserve all recovery infrastructure and newly written artifacts.
- Disable the in-app scheduler or Litestream independently if measured write latency, SQLite busy errors, CPU/memory, or lag crosses the approved threshold.
- Never roll back to SQLite below 3.51.3, bcrypt-only verification after an Argon2id write, or browser-readable bearer authentication after cookie cutover.
- Rotate secrets create-new → verify → switch → observe → revoke-old. Never delete the old secret before the replacement is proven.
- Governance Object Lock may be retained during rollback. Do not enable Compliance mode until policy approval and a successful restore drill.
- A code rollback is not a data rollback. If schema or accounting data changed, freeze writes and follow the incident procedure instead of replacing the database casually.

## Phase Two boundary

PostgreSQL and Railway PITR remain deferred. Reassess only after both an encrypted-snapshot restore and a Litestream timestamp drill succeed, or earlier if measured concurrency, volume, compliance, RPO, or RTO exceeds SQLite's operating envelope. Any PostgreSQL move requires a separate migration plan with write freeze, final SQLite snapshot, key/sequence and monetary reconciliation, rollback criteria, and proof that PITR coverage has begun.
