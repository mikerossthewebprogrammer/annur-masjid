# Quarterly restore drill checklist

Run once per quarter and after a material change to encryption format, IAM/KMS policy, backup scheduler, SQLite schema, Litestream configuration, or recovery ownership. Alternate primary recovery sources across quarters and include a timestamp-selection exercise at least once per year.

## Authorization and prerequisites

- [ ] Drill date, maintenance boundaries, operator, and independent approver recorded.
- [ ] Primary and backup recovery custodians are named and available.
- [ ] Recovery runbook is accessible outside Railway.
- [ ] Temporary recovery environment/path is isolated, encrypted, new, outside `/data`, and has a destruction deadline.
- [ ] Recovery credentials are short-lived, MFA-protected, and separate from Railway runtime credentials.
- [ ] No production write, deployment, import, migration, or live cutover is authorized by this drill.
- [ ] Target RPO/RTO recorded: snapshot ≤24 hours; Litestream ≤5 minutes when tested; initial RTO ≤2 hours.

If a custodian, alert destination, or access path is unresolved, mark the drill blocked and escalate. Do not substitute a production runtime credential.

## Snapshot restore exercise

- [ ] Select a committed daily snapshot and record its expected recovery point before access.
- [ ] Periodically select a monthly/annual tier to exercise long-retention artifacts.
- [ ] Assume the separate recovery role and verify caller identity.
- [ ] Restore to a new non-symlinked target using [sqlite-restore.md](./sqlite-restore.md).
- [ ] Verify final commit marker, manifest/envelope/KMS context, checksums, and authentication tags.
- [ ] Verify integrity exactly `ok`, zero foreign-key rows, supported schema, business invariants, counts, and accounting totals.
- [ ] Perform approved read-only spot checks without copying personal or detailed financial data into evidence.
- [ ] Record measured RPO/RTO and result in [restore-drill-evidence.md](./restore-drill-evidence.md).

## Litestream exercise

Complete this section only after Litestream is enabled and its staging gate passed.

- [ ] Run a latest restore into a new path and validate it with the same invariants.
- [ ] Create or identify approved before/after marker transactions in staging.
- [ ] Select a timestamp after the expected marker and before the later marker.
- [ ] Restore to that timestamp and prove expected inclusion/exclusion.
- [ ] Record observed replication lag, RPO, RTO, and any missing history.

If Litestream is not enabled/proven, mark this section **not eligible**, not pass.

## Failure and alert exercise

- [ ] Trigger one approved staging failure such as corrupt artifact, KMS denial, S3 upload failure, stale replica, or withheld heartbeat.
- [ ] Confirm the external destination receives a sanitized explicit failure or dead-man alert.
- [ ] Confirm no secret, token, key, personal data, object content, or detailed financial value appears in the event.
- [ ] Record delivery time, acknowledgement time, escalation result, and owner.

## Disposable cutover-sanitization test

- [ ] Preserve the validated evidence artifact read-only.
- [ ] Make a separate disposable copy.
- [ ] Revoke captured sessions/challenges and advance the authentication epoch on the copy.
- [ ] Expire backup leases and mark interrupted runs failed on the copy.
- [ ] Re-run validation and prove a pre-restore cookie cannot authenticate.
- [ ] Destroy the disposable copy by the recorded deadline.

## Stop/go and closure

- [ ] Any integrity, authentication, checksum, schema, or accounting mismatch is marked **STOP** with no cutover recommendation.
- [ ] RPO/RTO misses have a remediation owner and deadline.
- [ ] Alert failures have an escalation owner and deadline.
- [ ] Decrypted files, temporary credentials, and unsanitized logs are destroyed by policy deadline.
- [ ] Operator and independent approver sign the sanitized evidence.
- [ ] Next drill date/source and follow-up changes are recorded.

A successful drill proves recoverability only. It does not authorize Compliance Object Lock, live replacement of `/data`, or PostgreSQL migration.
