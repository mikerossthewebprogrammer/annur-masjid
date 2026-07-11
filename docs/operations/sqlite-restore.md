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
