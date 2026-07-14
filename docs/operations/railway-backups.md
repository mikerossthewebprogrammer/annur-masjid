# Railway volume backups and the production change gate

This runbook covers the fast, same-environment recovery layer and the controlled gate for production deploys, imports, and migrations. Railway backups are not the off-site disaster-recovery layer; the AWS resources in `infra/aws/backup-stack.yaml` prepare the independent snapshot and Litestream stores used by later units.

## Safety boundary

- Production service: `annur-masjid`
- Production volume: `annur-masjid-volume`
- Required mount: `/data`
- Live database: `/data/data.sqlite`
- Keep the service at one replica. The container also holds a non-blocking advisory lock beside the database for the full Litestream-supervised application lifecycle; an overlapping owner exits before migration. Do not bypass this guard or allow overlapping production mutations.
- Never wipe the volume as a cleanup step. Wiping it also removes its Railway backups.
- Railway backups restore only into the same project and environment.
- Restoring an older Railway backup removes newer Railway backups. Create and verify an off-site snapshot before any restore.

## Enable the three native schedules

Railway's documented Public API lists backup schedules but does not document a schedule-create/update mutation. Activate schedules in the dashboard; neither the repository script nor the workflow invents an API for this.

1. Open the production `annur-masjid` service.
2. Open **Backups** and select `annur-masjid-volume` mounted at `/data`.
3. Enable all three schedules:
   - Daily: every 24 hours, retained for 6 days.
   - Weekly: every 7 days, retained for 1 month.
   - Monthly: every 30 days, retained for 3 months.
4. Record a screenshot or exported evidence showing the volume instance ID, mount, environment, and all three schedules.
5. Recheck the schedules after any volume replacement or restore.

Manual volume backups are admitted only when used data is at most 50% of the volume capacity. The gate queries `currentSizeMB` and `sizeMB` and fails before mutation when this boundary is exceeded. Increase the volume before the gate is needed; do not bypass the check.

## Provision the reviewable AWS boundary

`infra/aws/backup-stack.yaml` creates:

- a versioned snapshot bucket with Governance Object Lock, SSE-KMS, Block Public Access, and tiered post-retention lifecycle cleanup;
- a separately keyed/versioned/Object-Locked Litestream bucket with lifecycle-managed history;
- separate snapshot-writer, Litestream, and alert-publisher IAM users, without access-key resources;
- separate metadata-verifier and read/decrypt recovery roles;
- an SNS topic with no assumed subscription, an opt-in dead-man alarm contract, and CloudTrail S3 data-event logging.

Both recovery buckets and both KMS keys use `DeletionPolicy: Retain` and `UpdateReplacePolicy: Retain`. Stack rollback or deletion must not be used to erase retained resources. Governance mode is intentional; do not change to Compliance mode until retention ownership is confirmed and a restore drill passes.

Snapshot lifecycle is tiered by prefix: `snapshots/daily/` defaults to 30 days,
`snapshots/monthly/` to 365 days, and `snapshots/annual/` to 1,095 days. The
snapshot writer may set retention when creating a new object so U3 can apply the
longer monthly and annual periods, but it cannot bypass Governance retention,
shorten a protected version, delete objects, or place or remove legal holds.

Validate and create a change set before deployment:

```bash
aws cloudformation validate-template \
  --template-body file://infra/aws/backup-stack.yaml

aws cloudformation deploy \
  --template-file infra/aws/backup-stack.yaml \
  --stack-name annur-masjid-recovery \
  --capabilities CAPABILITY_IAM \
  --no-execute-changeset \
  --parameter-overrides \
    RecoveryPrincipalArn='<separately-administered-principal-arn>' \
    RecoveryExternalId='<random-24+-character-value>' \
    VerifierPrincipalArn='<external-monitor-principal-arn>' \
    VerifierExternalId='<different-random-24+-character-value>'
```

Review the change set and IAM policy simulation before executing it. After creation:

1. Create access keys for `SnapshotWriterUserName`, `LitestreamUserName`, and `AlertPublisherUserName` separately and out-of-band. Never add `AWS::IAM::AccessKey` to the template.
2. Store each credential only in its intended sealed runtime secret set; do not reuse an identity across snapshot, replication, or alert paths.
3. Keep `RecoveryExternalId`, recovery-role access, and recovery instructions outside Railway.
4. Subscribe an approved external destination to `BackupSecurityEventsTopicArn`. The template deliberately creates no email, SMS, or webhook subscription.
5. Keep `EnableDeadManAlarm=false` until U3 publishes `DailySnapshotAgeSeconds` and the subscription is proven. Then update the stack with the alarm enabled and intentionally withhold a staging heartbeat to test it.

## Configure the protected GitHub environment

Create a GitHub environment named `production`, require authorized reviewers, prevent self-review where available, and restrict deployment to `main`.

Environment secrets:

- `RAILWAY_TOKEN`: scoped Railway account/workspace token that can read the exact volume, create/list backups, query workflow status, and deploy the exact service. If a project token is used instead, set `RAILWAY_TOKEN_TYPE=project` so the gate sends Railway's `Project-Access-Token` header.
- `BACKUP_GATE_ATTESTATION_SECRET`: independent random value of at least 32 bytes.
- `BACKUP_ALERT_WEBHOOK_URL`: optional HTTPS endpoint outside Railway. Leave unset until a destination is chosen.

Railway sealed runtime variables (not GitHub workflow secrets):

- `BACKUP_AWS_ACCESS_KEY_ID` / `BACKUP_AWS_SECRET_ACCESS_KEY`: snapshot-writer credentials used explicitly by only the encrypted daily snapshot S3/KMS clients.
- `LITESTREAM_AWS_ACCESS_KEY_ID` / `LITESTREAM_AWS_SECRET_ACCESS_KEY`: separate Litestream-user credentials expanded only into the singular replica configuration.
- `ALERT_AWS_ACCESS_KEY_ID` / `ALERT_AWS_SECRET_ACCESS_KEY`: a third purpose-specific credential pair required when CloudWatch or SNS publishing is enabled.
- `BACKUP_ALERT_SNS_TOPIC_ARN`: the stack output used for sanitized backup, replication, CSP, and security events.

Do not configure generic `AWS_ACCESS_KEY_ID` or `AWS_SECRET_ACCESS_KEY` in Railway. Explicit purpose credentials prevent the snapshot writer, Litestream, and CloudWatch alert path from silently sharing or falling back to another role. The restore role remains outside Railway.

Environment variables:

- `RAILWAY_PROJECT_ID`
- `RAILWAY_ENVIRONMENT_ID`
- `RAILWAY_SERVICE_ID`
- `RAILWAY_VOLUME_ID`
- `RAILWAY_VOLUME_INSTANCE_ID`
- `RAILWAY_TOKEN_TYPE`: `account` (default bearer header) or `project` (`Project-Access-Token` header).
- `BACKUP_ALERT_REQUIRED`: set `true` only after the external endpoint is operational and its availability is accepted as a deployment dependency.

Disable immediate GitHub autodeploy in Railway so it cannot bypass the backup gate. Restrict dashboard deploy access. The production path is `.github/workflows/deploy-production.yml`, triggered by every push to `main` and available for manual dispatch from `main`. A workflow run:

1. serializes through a production mutation concurrency group;
2. verifies the exact project, environment, service, volume, volume instance, and `/data` mount;
3. checks the 50% capacity boundary;
4. creates a uniquely named manual backup through Railway GraphQL;
5. polls the returned workflow ID to `Complete` and confirms the new backup appears in the list;
6. signs an attestation bound to the action and exact 40-character commit SHA;
7. verifies and consumes that short-lived attestation;
8. deploys the same checked-out commit with a pinned Railway CLI.

Any failed or unknown API response, workflow error, timeout, identity mismatch, stale/reused attestation, alert failure when required, or non-`main` ref stops before `railway up`. The script never prints `RAILWAY_TOKEN`.

## Gate an import or migration

Imports and migrations must use the same trusted runner and concurrency lock as deployments. Set the same environment variables and secrets, then create and consume a matching attestation immediately before the operation:

```bash
attestation="$RUNNER_TEMP/railway-backup-attestation.json"
commit_sha="$(git rev-parse HEAD)"

node scripts/railway-backup-gate.mjs create \
  --action migration \
  --commit "$commit_sha" \
  --attestation-file "$attestation"

node scripts/railway-backup-gate.mjs verify \
  --action migration \
  --commit "$commit_sha" \
  --attestation-file "$attestation" \
  --consume

# Only after successful consumption:
npm --prefix server run migrate
```

Use `--action import` for an import. An attestation cannot be reused for a different action, commit, project, environment, service, or volume, and `--consume` creates an exclusive `.consumed` marker. Do not copy an attestation to another runner or extend its one-hour maximum lifetime.

## Failure and incident procedure

- If backup creation or verification fails, leave production unchanged and investigate the Railway workflow and volume capacity.
- If the optional webhook fails while `BACKUP_ALERT_REQUIRED=false`, the gate warns but continues. Once alert delivery is a production acceptance requirement, set it to `true`.
- If the workflow reports success but the named backup never appears, treat the gate as failed and contact Railway support; do not deploy.
- Before a Railway restore, capture the current/damaged state through the independent off-site path, freeze writes, record the selected backup ID, and obtain the required recovery approvals.
- A restored Railway volume is staged for review and redeployment. Validate it before applying staged changes; keep the unmounted prior volume until reconciliation completes.

Primary platform references: [Railway volume backups](https://docs.railway.com/volumes/backups) and [Railway volume Public API](https://docs.railway.com/integrations/api/manage-volumes).
