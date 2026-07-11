# SQLite restore runbook

This procedure restores one committed encrypted snapshot into a **new, isolated file**. It never opens the application database singleton, never overwrites a file, and has no `--force` option. A verified drill artifact is not a production cutover.

## Recovery access

Use a dedicated recovery IAM role, separate from the application's backup-writing role. It should have only `s3:GetObject` for the snapshot prefix and `kms:Decrypt` for the recovery KMS key, constrained by the encryption context below. Require MFA and short-lived credentials. The application role should not have decrypt permission.

Before a drill, assume the recovery role outside the application and verify it:

```sh
aws sts assume-role --role-arn "$RECOVERY_ROLE_ARN" --role-session-name restore-drill --serial-number "$MFA_ARN" --token-code "$MFA_CODE"
aws sts get-caller-identity
```

Export the returned temporary `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and `AWS_SESSION_TOKEN` only in the recovery shell. Record the caller ARN in the evidence form; never paste credentials into the form or command history.

## Artifact format version 1

Committed backups have this exact key layout:

```text
snapshots/{daily|monthly|annual}/YYYY-MM-DD/{runId}/
  database.sqlite.enc
  validation.enc
  manifest.json
  COMMITTED.json
```

`COMMITTED.json` is written last and exactly binds `formatVersion`, `runId`, `tier`, and `backupDay`. The restore refuses an absent or mismatched marker.

`manifest.json` has `formatVersion: 1`, the same public envelope (`runId`, `backupDay`, `tier`, `prefix`), `algorithm: AES-256-GCM`, `kmsKeyId`, `encryptedDataKey`, and descriptors for `database` and `encryptedValidationReport`. Each descriptor binds the ciphertext byte size, SHA-256, 12-byte IV, and 16-byte authentication tag. Both encrypted objects use canonical JSON of the public envelope as AES-GCM additional authenticated data.

The KMS encryption context must exactly be:

```json
{"application":"annur-masjid","backupDay":"YYYY-MM-DD","runId":"...","tier":"daily|monthly|annual"}
```

Canonical JSON sorts object keys recursively and contains no insignificant whitespace. Format version 1 uses standard padded Base64 for binary fields and lowercase hexadecimal SHA-256. Any incompatible change requires a new format version and a restore compatibility test.

## Restore and verify

Choose a newly created operator-controlled directory outside `/data`. Its complete path must resolve directly: the target and its parent cannot be symlinks, the target must not exist, and the target must not equal the configured live database path.

```sh
mkdir -m 700 /private/tmp/annur-restore-drill
npm --prefix server run restore -- \
  --bucket "$BACKUP_S3_BUCKET" \
  --prefix "snapshots/monthly/2026-07-01/RUN_ID" \
  --target /private/tmp/annur-restore-drill/recovered.sqlite \
  --kms-key-id "$BACKUP_KMS_KEY_ID" \
  --region us-east-1
```

The command fetches only the final committed set, authenticates its manifest/envelope/ciphertexts/report, decrypts through KMS, runs SQLite integrity and foreign-key checks, validates the current schema and business invariants, and reconciles critical counts and accounting totals against the encrypted source report. It publishes the `0600` output only after every check succeeds.

If any step fails, preserve non-secret logs, alert administrators, and investigate. Do not bypass the check or copy the live WAL database as a substitute.

## Quarterly drill

1. Select a recent daily snapshot and an older monthly snapshot. Record selection and expected recovery point before restoring.
2. Assume and verify the recovery role, then restore each snapshot to a fresh directory.
3. Record command status, elapsed time, schema version, integrity status, critical counts, and accounting totals in [restore-drill-evidence.md](./restore-drill-evidence.md).
4. Open the restored file read-only for approved spot checks. Never connect the production application to the drill artifact.
5. Confirm measured RPO and RTO meet policy, document exceptions, alert the owner, and securely delete drill files by the recorded deadline.

## Controlled cutover preparation

Production cutover is a separate, approved incident procedure. First preserve the verified restore artifact read-only. Make a second disposable copy and run `sanitizeRestoredDatabaseForCutover()` against that copy only. It advances the global authentication epoch placeholder, clears session/challenge tables when present, expires leases, and marks interrupted backup runs failed. Re-run validation after sanitation.

Never sanitize or otherwise mutate the evidence artifact. Human approval, maintenance mode, a final pre-cutover backup, application configuration changes, and post-cutover validation are required before any production switch. The restore CLI deliberately does not automate those actions.

## Litestream point-in-time restore

Litestream is an independent low-RPO layer. It uses a separate S3 bucket, KMS key, and IAM role from immutable daily snapshots. Version 0.5.14 is pinned in the production image. The Railway runtime role needs `s3:GetBucketLocation`, `s3:ListBucket`, `s3:ListBucketMultipartUploads`, `s3:GetObject`, `s3:GetObjectVersion`, `s3:PutObject`, `s3:AbortMultipartUpload`, and `s3:ListMultipartUploadParts` only on the Litestream store, plus `kms:Decrypt`, `kms:DescribeKey`, `kms:Encrypt`, and `kms:GenerateDataKey` on its key. It must not have object-delete, retention-bypass, bucket-administration, or KMS-administration actions. Litestream therefore has a broader confidentiality boundary than the write-only daily snapshot role.

Use separate recovery credentials and the exact replica URL recorded outside this repository. For these Litestream drill commands only, map the assumed recovery role's temporary access key and secret into `LITESTREAM_AWS_ACCESS_KEY_ID` and `LITESTREAM_AWS_SECRET_ACCESS_KEY` because the checked-in configuration intentionally refuses generic or snapshot-writer credentials. Export the replica URL as `LITESTREAM_REPLICA_URL` and set `DB_PATH` to the configured source database path. When `-config` is used, Litestream accepts that configured database path as its positional argument and rejects a replica URL there. Unset the credentials when the drill ends. Every target below must be a new file in a real, non-symlinked directory outside `/data`. Never add `-force` or restore directly to the live path.

First generate a machine-readable plan without writing a database:

```sh
mkdir -m 700 /private/tmp/annur-litestream-drill
litestream restore -config config/litestream.yml -dry-run -json \
  -o /private/tmp/annur-litestream-drill/latest.sqlite \
  "$DB_PATH" > /private/tmp/annur-litestream-drill/latest-plan.json
```

Review that `source`, `target_path`, transaction range, and file list are present. Treat replica URLs, object names, transaction IDs, and timestamps as operational metadata; keep the JSON evidence access-controlled and redacted when copied into the drill form.

Restore the latest recoverable transaction into another new path:

```sh
litestream restore -config config/litestream.yml -json \
  -o /private/tmp/annur-litestream-drill/latest-restored.sqlite \
  "$DB_PATH"
npm --prefix server run litestream:validate -- \
  /private/tmp/annur-litestream-drill/latest-restored.sqlite
```

For a timestamp drill, choose an RFC3339 UTC timestamp after the first marker transaction and before a later marker. Dry-run it first, then restore to a second fresh path:

```sh
RECOVERY_TIMESTAMP=2026-07-11T12:34:00Z
litestream restore -config config/litestream.yml -dry-run -json \
  -timestamp "$RECOVERY_TIMESTAMP" \
  -o /private/tmp/annur-litestream-drill/timestamp.sqlite \
  "$DB_PATH"
litestream restore -config config/litestream.yml -json \
  -timestamp "$RECOVERY_TIMESTAMP" \
  -o /private/tmp/annur-litestream-drill/timestamp-restored.sqlite \
  "$DB_PATH"
npm --prefix server run litestream:validate -- \
  /private/tmp/annur-litestream-drill/timestamp-restored.sqlite
```

Confirm the earlier marker is present and the later marker is absent using approved read-only queries. Record the selected timestamp, Litestream TXID, integrity and foreign-key results, critical counts, accounting totals, actual RPO, and actual RTO. Preserve the restored files read-only until review, then securely delete them by the evidence deadline. A successful restore remains an isolated drill artifact, not authorization for live cutover.

## Litestream status monitoring

Do not treat the application child process, Litestream process, or age of the newest S3 object as proof that replication is current. An idle database correctly creates no new replica object. The application therefore polls Litestream 0.5.14's supported loopback Prometheus endpoint every 60 seconds for local TXID, sync count, sync errors, checkpoint errors, verification errors, and WAL size. If local TXID advances without sync progress for more than five minutes, or a supported error counter is non-zero, it sends a sanitized event and metric to the external destination. An unchanged TXID is healthy idle state, not lag.

The monitor starts and stops with the supervised application lifecycle by default in production. Set `LITESTREAM_MAX_LAG_SECONDS=300`, `LITESTREAM_MONITOR_INTERVAL_MS=60000`, and the external webhook or CloudWatch namespace. `LITESTREAM_METRICS_URL`, if overridden, is restricted to the loopback `/metrics` endpoint. For a one-shot in-container diagnostic, run:

```sh
npm --prefix server run litestream:status
```

The emitted payload contains status, pending-sync seconds, threshold, error count, and timestamps; it omits database path, bucket, replica URL, object names, and credentials. The alert destination must be outside Railway and the primary database. Supported metrics demonstrate the local replication pipeline is progressing, while the quarterly latest/timestamp restore remains the authoritative end-to-end proof that remote history is usable.
