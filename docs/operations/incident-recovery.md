# Accounting incident and recovery procedure

Use this procedure for suspected corruption, accidental deletion, volume loss, credential compromise, or unavailable accounting service. It does not authorize an automatic production overwrite.

## Immediate response

1. Open an incident record using a non-sensitive identifier and start a UTC timeline.
2. Page the primary recovery custodian and backup custodian. If either is still **UNRESOLVED**, production recovery is blocked except for containment that preserves evidence.
3. Freeze accounting writes and stop deploys, imports, migrations, backup pruning, secret revocation, and cleanup jobs that may destroy evidence.
4. Preserve the current/damaged state through an off-site capture when safe. Never copy the live SQLite file while WAL writes continue.
5. Record the production project, environment, service, volume instance, mount, deployment commit, last known good transaction time, and last successful recovery artifact without recording personal or financial detail.
6. If credentials may be compromised, create replacement credentials, verify them, then restrict/revoke the old credentials. Preserve audit evidence.

## Choose the recovery source

| Situation | Preferred source | Caveat |
|---|---|---|
| Recent application/deployment error with healthy Railway project | Railway volume backup | Same project/environment only; restore may remove newer Railway backups |
| Project loss, volume wipe, or independent disaster recovery | Encrypted S3 snapshot | RPO target is 24 hours; requires separate read/decrypt role |
| Need a point shortly before a known bad write | Litestream timestamp restore, only if already proven | Do not rely on Litestream until its soak and timestamp drill are signed off |
| Source integrity uncertain | Compare multiple isolated restores | Never promote an artifact that fails any reconciliation invariant |

Before any Railway restore, capture and verify an off-site snapshot of the current/damaged state. Railway backups are unavailable outside the same project/environment, a volume wipe removes its backups, manual backup admission is limited by the 50% capacity boundary, and restoring an older backup removes newer Railway backups.

## Isolated validation

1. Restore to a new path/environment outside `/data`; never overwrite an existing target.
2. Verify the committed marker, authenticated manifest/encryption context, ciphertext checksums, and AES-GCM tags.
3. Require `PRAGMA integrity_check` to return exactly one `ok` row and `foreign_key_check` to return zero rows.
4. Reconcile schema version, critical counts, accounting income/expense/balance, payment allocations, payment-ledger links, references, settings JSON, and expected audit/sentinel records against the encrypted source report.
5. Measure recovery point and elapsed restore time against the 24-hour snapshot RPO, five-minute Litestream RPO when applicable, and two-hour initial RTO.
6. Record only sanitized results in [restore-drill-evidence.md](./restore-drill-evidence.md). Do not attach the database, decrypted report, credentials, keys, tokens, or detailed financial values.

Any mismatch is a **stop**. Preserve the artifact read-only, notify the recovery owners, and select another recovery point or investigate. Do not waive a reconciliation failure.

## Live cutover approval

Live cutover requires all of the following:

- two distinct approvals;
- a current off-site capture of the damaged/pre-cutover state;
- an active write freeze and named rollback owner;
- a validated artifact and recorded RPO/RTO;
- a disposable copy on which session/challenge revocation, authentication-epoch advancement, expired backup leases, and interrupted-run sanitation have been tested;
- exact application/volume switch steps and health/accounting smoke checks;
- a retained path back to the pre-cutover state.

After approval, cut over during the recorded maintenance window, keep the old volume/artifact unmodified, validate health and approved accounting sentinels, confirm backup and alerting resume, and obtain business-owner sign-off before reopening writes.

## Rollback and closure

- If post-cutover checks differ, stop writes and revert the service pointer/configuration to the preserved pre-cutover state. Do not merge databases manually.
- If the application fails but data validates, roll back only to an artifact compatible with the current schema, SQLite floor, password hashes, and cookie-session boundary.
- Rotate affected secrets using create-new → verify → switch → observe → revoke-old.
- Record root cause, data-loss interval if any, actual RPO/RTO, alert performance, remediation owner/deadline, and next drill change.
- Securely destroy decrypted working copies by the approved deadline and record deletion verification.

PostgreSQL/PITR is not an incident-time shortcut. It remains a separately planned Phase Two decision.
