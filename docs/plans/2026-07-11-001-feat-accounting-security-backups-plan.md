---
title: Accounting Security and Backup Hardening - Plan
type: feat
date: 2026-07-11
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
execution: code
product_contract_source: ce-plan-bootstrap
---

# Accounting Security and Backup Hardening

## Goal Capsule

Protect the production accounting and administrative data against corruption, operator error, infrastructure loss, credential theft, and unauthorized browser access while keeping the current single-service SQLite architecture. Phase One is complete only when Railway-native backups, independent encrypted S3 snapshots, Litestream point-in-time recovery, hardened administrator authentication, external alerting, and documented restore drills all work in production. PostgreSQL migration and Railway PITR are a separate Phase Two decision after Phase One recovery is proven.

## Product Contract

### Summary

The application currently stores its live SQLite database on a Railway volume at `/data`, but it depends on same-environment recovery and exposes sensitive administration through bearer JWTs in `localStorage`. This release adds independent, immutable recovery paths and replaces the browser authentication boundary with revocable cookie sessions, CSRF protection, stronger passwords, lockout controls, and mandatory administrator MFA.

The design deliberately uses multiple recovery layers:

1. Railway volume backups for fast same-project restoration.
2. Daily client-encrypted SQLite snapshots in a separate AWS account boundary for disaster recovery.
3. Litestream replication in a separate bucket for low-RPO, point-in-time recovery.

No single layer is treated as sufficient, and no backup is accepted until a restore procedure has validated it.

### Problem Frame

- Railway volume backups are useful but are tied to the same project and environment; wiping the volume removes those backups.
- Copying `data.sqlite` while WAL writes occur is not a safe backup strategy.
- The current JSON backup contains secrets such as `users.password_hash` and is neither a safe portable export nor a complete disaster-recovery artifact.
- The current JWT bearer token is readable by JavaScript, is stored in `localStorage`, and cannot be immediately revoked.
- Login controls currently allow six-character passwords and have no durable account throttling or MFA.
- The service has permissive CORS and lacks a deliberate security-header and sensitive-cache policy.
- The current `better-sqlite3` lock resolves SQLite 3.49.2. SQLite documents a rare WAL-reset corruption race through SQLite 3.51.2 when two or more connections write or checkpoint; Litestream adds another connection and checkpoint activity.
- Backup/security failures recorded only in the primary database cannot warn administrators when that database or service is unavailable.

### Requirements

#### Recovery and data integrity

- **R1 — Railway recovery layer.** Confirm the production database remains on the mounted `/data` Railway volume; enable Railway daily, weekly, and monthly backup schedules with the platform’s 6-day, 1-month, and 3-month retention; require a successful manual volume snapshot before every controlled deployment, import, or migration.
- **R2 — Safe SQLite runtime.** Upgrade `better-sqlite3` to a release bundling SQLite 3.51.3 or newer before Litestream is enabled, pin the production Node major, and fail CI/startup validation when the runtime SQLite version is below the safe floor.
- **R3 — Consistent verified snapshots.** Create snapshots through the live singleton connection’s `db.backup()` API, serialize all backup jobs, and verify `integrity_check`, `foreign_key_check`, schema version, and accounting sentinel queries before encryption or upload.
- **R4 — Pre-upload encryption.** Envelope-encrypt every verified snapshot locally with AES-256-GCM and a fresh AWS KMS data key; upload only ciphertext and a non-sensitive authenticated manifest. Railway must never hold decryption permission.
- **R5 — Immutable off-site retention.** Store snapshots in a dedicated S3 Object Lock bucket with versioning, Block Public Access, SSE-KMS, CloudTrail visibility, write-only runtime permissions, and distinct immutable keys for approximately 30 daily, 12 monthly, and multiple annual copies.
- **R6 — Continuous recovery.** Run one pinned Litestream 0.5 process beside the application, replicate to a separately permissioned S3 bucket, monitor replication lag, and prove both latest and timestamp restores into isolated paths.
- **R7 — External observability.** Send sanitized backup, upload, replication-lag, restore-drill, and security events outside the primary database; add a dead-man monitor that alerts when no daily success arrives within the agreed window.
- **R8 — Deliberate export boundaries.** Replace the existing all-table JSON backup with a documented redacted portable export. Full disaster recovery uses encrypted SQLite snapshots, never JSON.
- **R9 — Tested recovery.** Provide safe restore tooling and runbooks that restore only to a new path/environment, validate integrity and accounting totals, measure RPO/RTO, and record a quarterly drill without overwriting the live database.

#### Authentication and application security

- **R10 — Revocable browser sessions.** Replace `localStorage` JWTs with high-entropy opaque session tokens stored only as SHA-256 hashes server-side and delivered through an `HttpOnly`, `Secure`, `SameSite=Strict`, host-only cookie in production. Sessions have idle and absolute expiry and are revoked on logout or sensitive account changes.
- **R11 — CSRF and origin boundary.** Require a session-bound CSRF token plus Origin/Fetch Metadata validation on unsafe requests; remove wildcard production CORS and allow only exact configured production and development origins.
- **R12 — Password and abuse controls.** Enforce at least 12 characters now, accept at least 64 characters including spaces/Unicode, block common or compromised passwords, use Argon2id for new hashes, transparently upgrade successful legacy bcrypt logins, rate-limit by IP/subnet, and persist progressive account lockouts.
- **R13 — Administrator MFA.** Require TOTP for administrators, keep enrollment pending until proof, encrypt TOTP secrets independently, hash one-use recovery codes, prevent accepted-code replay, and require step-up proof for exports, user/role changes, password changes, and MFA changes.
- **R14 — HTTP and PWA hardening.** Add Helmet, staged CSP reporting/enforcement, HSTS only in production after proxy validation, `no-store` on sensitive endpoints, and explicit service-worker bypass for `/api/**` while retaining caching for hashed static assets.
- **R15 — Secrets and audit boundary.** Rotate/seal production secrets, separate backup-writer, Litestream, MFA, session, alert, and restore credentials by purpose, and ensure no secrets appear in logs, manifests, exports, repository history, or browser storage.

#### Deferred architecture

- **R16 — PostgreSQL Phase Two.** Do not migrate the database engine in this release. Reassess PostgreSQL and Railway PITR only after a successful encrypted-snapshot restore and Litestream timestamp drill, or earlier if concurrency, volume, compliance, or RPO/RTO requirements exceed SQLite’s operating envelope.

### Actors and Key Flows

- **Administrator:** signs in with password and TOTP, manages accounting/users, requests redacted exports, and performs step-up authentication for sensitive actions.
- **Backup scheduler:** catches up after restart, leases a daily run, produces and validates a snapshot, encrypts it, uploads immutable artifacts, and emits success or failure externally.
- **Deployment operator/workflow:** creates and verifies a Railway volume snapshot before triggering a deployment; aborts if the gate fails.
- **Recovery operator:** assumes a separate read/decrypt role, restores to isolated storage, runs validation, records RPO/RTO, and explicitly approves any later production cutover.
- **Litestream process:** continuously replicates the SQLite WAL/LTX stream and exposes enough status for lag monitoring; it never replaces the daily snapshot path.
- **External monitor:** receives event heartbeats and alerts on explicit failures or missing daily successes.

### Acceptance Examples

- **AE1:** Given production is about to deploy, when the Railway volume snapshot cannot be created or verified, then deployment does not begin and an external failure event identifies the gate and environment without exposing secrets.
- **AE2:** Given writes continue during a daily backup, when `db.backup()` completes, then the isolated snapshot opens successfully, returns exactly `ok` from `integrity_check`, returns no rows from `foreign_key_check`, passes schema/accounting sentinels, and contains a consistent recovery point.
- **AE3:** Given snapshot integrity fails, when the job terminates, then no object is uploaded, temporary plaintext is removed in `finally`, the failed run is recorded, and the external alert arrives.
- **AE4:** Given Railway runtime credentials are compromised, when an attacker uses them against the snapshot bucket, then they cannot read, decrypt, shorten retention, bypass governance, or delete prior snapshots.
- **AE5:** Given a recovery operator selects yesterday’s snapshot, when restore tooling runs, then it decrypts to a new path, validates integrity/schema/table counts/accounting totals, and refuses to target `/data` or overwrite an existing file.
- **AE6:** Given a marker transaction and a timestamp after it, when Litestream restores to isolated storage at that timestamp, then the expected marker is present, later markers are absent, validation passes, and achieved RPO/RTO are recorded.
- **AE7:** Given a valid username and password but missing MFA, when an administrator signs in, then no authenticated session is issued until TOTP or a valid one-use recovery code succeeds.
- **AE8:** Given an authenticated browser without the matching CSRF proof or allowed Origin, when it sends a mutation, then the server rejects it without changing state.
- **AE9:** Given a password, role, active-state, or MFA reset occurs, when an older session next calls the API, then it is rejected immediately.
- **AE10:** Given the PWA has previously cached the app shell, when a user signs out and opens an API route offline, then no authenticated API response is served from the service-worker cache.

### Success Criteria

- Railway shows all three native schedules active on the correct production volume and the controlled deploy path proves the pre-deployment snapshot gate.
- Seven consecutive daily encrypted snapshots succeed, with at least one daily/monthly tier boundary test and no plaintext snapshot left on disk after each run.
- A deliberately corrupt snapshot, failed KMS call, failed S3 upload, stale Litestream replica, and missing daily heartbeat each produce an external alert.
- A separate recovery role restores one daily snapshot and one Litestream timestamp into isolated storage; both pass integrity, schema, foreign-key, row-count, and accounting-total checks.
- The measured daily-snapshot RPO is at most 24 hours; the Litestream RPO target is configured and demonstrated at 5 minutes or less under normal service operation. Initial restore-time objective is 2 hours or less and is revised from drill evidence.
- No bearer token remains in `localStorage`; every sensitive mutation requires a valid session, origin, and CSRF proof.
- Every active administrator has verified MFA plus stored recovery codes before MFA enforcement completes.
- Security tests prove revocation, lockout, cookie attributes, no-store behavior, redacted export, and PWA API-cache bypass.
- No production secret or decrypt-capable credential is available to the browser, committed repository, primary database, snapshot manifest, or Railway backup-writer role.

### Scope Boundaries

#### In scope

- Production Railway volume schedules and gated manual snapshots.
- AWS KMS/S3 infrastructure for immutable snapshots and separate Litestream replication.
- Backup, restore, alerting, and verification code and runbooks.
- Controlled deployment packaging for Litestream.
- Authentication/session, password, MFA, CORS/CSRF, security headers, caching, and PWA security changes.
- Quarterly restore-drill procedure and evidence template.

#### Out of scope

- PostgreSQL migration or enabling Railway PostgreSQL PITR.
- Multi-region active/active service or database operation.
- Storing complete decrypt credentials in Railway for convenience.
- Automatic overwrite of the live production database during restore.
- Legal conclusions about financial-record retention; annual duration remains an operator policy decision.
- Removing all React inline styles solely to achieve a nonce/hash-only `style-src`; this may follow the initial CSP rollout.
- Replacing Railway as the primary hosting platform.

### Dependencies and Policy Inputs

- Existing AWS account `593489476548` for dedicated backup infrastructure.
- Existing Railway project “Sarkarbari Masjid,” production service `annur-masjid`, volume `annur-masjid-volume`, mount `/data`.
- A production alert destination outside Railway and the application database (email/webhook/on-call service) before rollout acceptance.
- A named recovery custodian/operator who can assume the restore role and retain recovery instructions outside Railway.
- Confirmation of final annual retention period before switching annual objects from Governance to Compliance mode.
- Controlled deployment ownership: Railway’s immediate GitHub autodeploy must be disabled or replaced so the backup gate truly precedes deployment.

## Planning Contract

### Key Technical Decisions

- **KTD1 — Fix SQLite before adding concurrency.** Upgrade `better-sqlite3` to a tested 12.x release whose bundled SQLite is at least 3.51.3. This supersedes the lower-change option of retaining major 11 because SQLite’s official WAL advisory applies to the currently bundled 3.49.2, and Litestream adds the exact second-connection/checkpoint condition that raises the risk.
- **KTD2 — Keep one fenced application writer.** All application writes and online snapshots use the exported singleton database connection. Railway stays at one replica, overlapping deploys are prohibited, and a startup ownership lock/fencing token ensures only one app-plus-Litestream pair owns `/data`. Litestream is a separate process opening the database file and is the only planned additional connection.
- **KTD3 — Separate recovery systems.** Use separate S3 buckets, KMS/IAM boundaries, and retention policies for immutable snapshots and Litestream. Snapshot artifacts are write-only and client-encrypted; Litestream needs replica read access for recovery and follows different object-lifecycle semantics.
- **KTD4 — Use KMS envelope encryption.** Each snapshot receives a fresh KMS data key and streaming AES-256-GCM encryption. The public envelope contains only format/encryption metadata, encrypted data key, IV/tag, ciphertext metadata, encrypted-report digest, and non-sensitive identifiers; plaintext checksums, schema/business values, and validation results stay inside the encrypted report defined by KTD16.
- **KTD5 — Keep read and decryption outside Railway.** Railway’s snapshot writer can call `kms:GenerateDataKey` and write narrowly scoped objects but cannot call `GetObject`/`HeadObject`, decrypt, delete, alter retention, or administer policies. The writer treats the checksum-aware PUT response as local completion evidence; a separate external verifier checks object presence/retention. A separately assumed restore role has `GetObject` and `kms:Decrypt` only for recovery.
- **KTD6 — Schedule inside the live app with fenced at-least-once semantics.** A separate Railway cron service cannot safely use the primary service’s singleton connection or volume. The app runs a persisted state machine with owner/fencing token, lease expiry/renewal, idempotent run IDs, atomic stage transitions, catch-up, and bounded retries. Crashes may create harmless immutable duplicates/orphans; the invariant is at least one final committed artifact per backup day, not exactly one upload.
- **KTD7 — Start Object Lock in Governance mode.** Prove uploads, lifecycle, and restore first. Move defined retention tiers to Compliance only after a successful drill and policy approval, because Compliance retention cannot be shortened even by root.
- **KTD8 — Pin Litestream 0.5 and avoid delete permission.** Package one pinned Litestream binary and run `litestream replicate -exec` in the same Railway container. Use the current singular `replica` configuration, disable Litestream retention initially, omit delete permission, keep auto-recover off, and let S3 lifecycle govern observed replica history.
- **KTD9 — Gate every mutation with a single-use attestation.** The app cannot safely snapshot a volume before its own new deployment starts, and Railway volumes are unavailable to pre-deploy commands. Disable immediate autodeploy and restrict dashboard deploy access. A concurrency-locked workflow creates a completed-backup attestation bound to project, environment, volume, action, source commit/import, issue time, and expiry; only the matching deploy, migration, or import may atomically consume it. A checklist alone is not a valid gate.
- **KTD10 — Prefer opaque sessions over JWT cookies.** A random session token stored only as a SHA-256 hash provides immediate revocation with less custom revocation machinery than retaining stateless JWTs. The browser receives only the secure cookie and an in-memory session-bound CSRF token.
- **KTD11 — Stage security policy changes.** Migrate auth with an explicit session cutover that invalidates old JWTs. Roll CSP from report-only to enforce after collecting violations. Enable HSTS only after Railway proxy/HTTPS validation. These staged cutovers reduce lockout and PWA regressions without leaving dual auth active indefinitely.
- **KTD12 — Make MFA mandatory with anti-lockout staging.** Administrators enroll and verify TOTP plus recovery codes during a bounded grace period. Enforcement begins only after at least one recovery path is verified for every active admin; sensitive actions require step-up immediately after enrollment.
- **KTD13 — Separate portable data from disaster recovery.** The browser export is an intentionally redacted, documented business-data format. It excludes password hashes, MFA/session/recovery data, secrets, and private metadata not needed for portability. Only the encrypted SQLite artifact is a complete recovery backup.
- **KTD14 — Require human approval for live restoration.** Restore tooling always targets a non-existing isolated path and has no routine `--force` behavior. A validated artifact can inform a separately approved Railway volume or database cutover, but automation never overwrites `/data`.
- **KTD15 — Split database construction, migration, and validation.** Side-effect-free modules accept explicit paths; recovery tools never import the live singleton. Production preflight fails closed on a missing, empty, corrupt, wrong-path, or unsupported database before creation, seeding, migration, listener startup, or replication. Pending migrations run exclusively before Litestream starts; normal app startup only asserts the expected schema. Production initialization is a separate explicit one-time action.
- **KTD16 — Bind artifact metadata cryptographically.** A canonical validation report containing schema and business-reconciliation values lives inside the encrypted package. A canonical public envelope is bound as AES-GCM AAD and to the KMS encryption context, run/tier/object identifiers, checksums, and encrypted validation-report digest; restore rejects any mismatch. The final commit object is uploaded last and is the only publication marker.
- **KTD17 — Use expand/contract for authentication state.** First deploy a rollback-compatible server that reads bcrypt and Argon2id plus the new session schema without enabling irreversible writes. Only then enable Argon2id rehashes and cookie-only auth. The retained rollback artifact must understand both hashes and secure-cookie sessions; rollback to the old bearer/bcrypt-only release is prohibited after cutover.

### High-Level Technical Design

These diagrams communicate boundaries and ordering; exact module interfaces may be refined during implementation without changing the security properties.

```mermaid
flowchart LR
    FILE["/data/data.sqlite and WAL"] --> DB["Singleton app connection"]
    FILE --> LITE["Separate pinned Litestream process"]
    DB --> API["Express application"]
    DB --> SNAP["Daily backup scheduler and db.backup"]
    SNAP --> CHECK["Integrity, FK, schema, accounting checks"]
    CHECK --> ENC["KMS data key and AES-256-GCM encryption"]
    ENC --> SB["Immutable snapshot bucket"]
    LITE --> LB["Separate Litestream bucket"]
    SNAP --> EVENTS["External events and heartbeat"]
    LITE --> EVENTS
    SB --> RESTORE["Separate restore role and isolated drill"]
    LB --> RESTORE
    RESTORE --> EVIDENCE["RPO/RTO and validation evidence"]
```

```mermaid
stateDiagram-v2
    [*] --> SignedOut
    SignedOut --> PasswordVerified: valid username and password
    PasswordVerified --> EnrollmentRequired: admin has no verified factor
    PasswordVerified --> MfaChallenge: verified factor exists
    EnrollmentRequired --> MfaChallenge: pending TOTP proves first code and recovery codes acknowledged
    MfaChallenge --> Authenticated: TOTP or unused recovery code succeeds
    Authenticated --> StepUpRequired: sensitive action or assurance expires
    StepUpRequired --> Authenticated: password plus current factor succeeds
    Authenticated --> Revoked: logout, password/role/active/MFA change, idle or absolute expiry
    Revoked --> SignedOut
```

```mermaid
sequenceDiagram
    participant Operator
    participant Gate as Deployment gate
    participant Railway
    participant App
    participant Recovery as Isolated recovery
    Operator->>Gate: Request deploy/import/migration
    Gate->>Railway: Create manual volume snapshot
    Railway-->>Gate: Snapshot identifier and success
    Gate->>Railway: Trigger deployment with matching attestation
    Railway->>App: Consume attestation and run production preflight
    App->>App: Apply pending migrations exclusively
    App->>App: Start pinned Litestream, then app asserts schema
    Note over Gate,Railway: Any snapshot failure aborts the change
    Operator->>Recovery: Start quarterly or incident drill
    Recovery->>Recovery: Restore new path, validate, measure RPO/RTO
    Recovery-->>Operator: Evidence and explicit cutover recommendation
```

### System-Wide Impact

- **Database lifecycle:** `server/db.js` currently opens the database and runs migrations during module import. The implementation must expose pre-migration hooks/version checks without allowing a new release to migrate before the external Railway snapshot gate has succeeded. New migrations add sessions, MFA, recovery codes, lockout state, backup leases/runs, and security audit events.
- **Server interfaces:** `server/auth.js` changes from bearer verification to session lookup. `server/index.js` gains cookie parsing, CSRF/origin middleware, exact CORS behavior, sensitive-cache headers, rate limits, MFA challenge/enrollment/step-up endpoints, redacted export, and backup status/actions.
- **Frontend interfaces:** `src/api.ts` stops reading/writing tokens, sends credentials and CSRF proofs, and handles session/MFA state. `src/auth/AuthContext.tsx` restores the session from `/api/auth/session`, clears legacy tokens once, and models pre-authentication versus authenticated state. Login/admin UI gains MFA enrollment/challenge and recovery-code acknowledgement.
- **Deployment lifecycle:** `railway.json` no longer launches Node directly; a pinned container/runtime launches Litestream with the app as its child. The controlled deployment workflow must snapshot before triggering Railway rather than after an autodeploy has begun.
- **PWA/cache lifecycle:** `vite.config.ts` must prevent runtime caching of `/api/**` and authentication/export responses while preserving the app shell and immutable assets. Logout cannot leave a cached private API response.
- **Failure propagation:** Backup failure prevents upload and emits an event; deployment-gate failure prevents deployment; version-floor failure prevents app startup before writes; Litestream lag does not stop normal writes but pages externally; restore validation failure prevents any cutover recommendation.
- **Restore state lifecycle:** A live cutover from an older snapshot must run a sanitation transaction that advances a global authentication epoch, revokes all sessions/challenges/step-up state, clears active backup leases, and marks interrupted runs. A read-only drill verifies this required sanitation plan without mutating its evidence artifact.
- **Security-state transactions:** Password/role/active/MFA updates and their required revocations commit atomically; recovery-code consumption, step-up transition, and accepted TOTP-counter advancement use conditional transactions so concurrent reuse permits exactly one commit.
- **Security boundary:** Railway holds upload/encrypt and replication credentials only. Restore/decrypt permissions, Object Lock administration, and KMS administration live outside the runtime. Step-up authorization is checked server-side on each sensitive action, not inferred from UI state.
- **Operational capacity:** Railway manual backups are limited to 50% of volume capacity; volume utilization and temporary snapshot free space must be checked. S3 versioning stores full versions and Object Lock delays lifecycle deletion, so storage cost and multipart cleanup are monitored.

### Assumptions

- Production remains one Railway application instance with one SQLite application writer during Phase One.
- Railway is the same-origin host for the built frontend and `/api`, so production CORS can be disabled unless deployment topology proves otherwise.
- AWS KMS and S3 are acceptable off-site providers and the current AWS account may host dedicated backup resources.
- A five-minute Litestream RPO and two-hour initial RTO are acceptable starting objectives; drill evidence may tighten them.
- A minimum of three annual artifacts is acceptable until the owner confirms a longer financial-record retention policy.

### Open Questions Requiring Owner Input Before Production Acceptance

- Which external alert destination should receive backup/security events and dead-man alerts?
- What exact annual retention period is required, and when may annual objects move from Governance to Compliance Object Lock?
- Who are the named restore custodians, and where will recovery-role access plus the runbook be escrowed outside Railway?
- What maintenance window should be used for the one-time cookie-session invalidation and mandatory MFA enrollment?

These questions do not block repository implementation or a staging deployment. They block the corresponding production acceptance gates and any irreversible Compliance retention setting.

## Implementation Units

### Unit Index

| Unit | Outcome | Depends on | Requirements |
|---|---|---|---|
| U1 | Safe pinned SQLite/Node baseline | — | R2, R15 |
| U2 | AWS and Railway recovery infrastructure | U1 | R1, R5, R7, R15 |
| U3 | Verified encrypted daily snapshots | U1, U2 | R3, R4, R5, R7 |
| U4 | Safe restore tooling and redacted export | U3 | R8, R9 |
| U5 | Continuous Litestream replication | U1, U2, U4 | R6, R7, R9 |
| U6 | Revocable cookie sessions and CSRF | U1 | R10, R11, R14, R15 |
| U7 | Password, throttling, and lockout hardening | U6 | R12, R15 |
| U8 | Mandatory administrator MFA and step-up | U6, U7 | R13, R15 |
| U9 | Headers, CORS, cache, and PWA hardening | U6 | R11, R14 |
| U10 | Controlled rollout, drills, and operational handoff | U2-U9 | R1-R16 |

### U1 — Establish a safe SQLite and runtime baseline

**Outcome:** The application cannot run Litestream or production migrations on a SQLite version affected by the disclosed WAL-reset race, and production uses a reproducible Node/runtime toolchain.

**Files:**

- Modify `server/package.json` and `server/package-lock.json` to pin a tested `better-sqlite3` 12.x release and an explicit Node 22 engine.
- Refactor `server/db.js` and add `server/database/open.js`, `server/database/migrate.js`, `server/database/preflight.js`, and `server/database/validate.js` so construction, migration, live startup, and path-explicit read-only recovery have no import-time side effects.
- Modify root `package.json`, `railway.json`, and add `.nvmrc` or equivalent Node-version declaration so build and runtime agree.
- Add `server/test/sqlite-runtime.integration.test.js`.

**Approach:** Upgrade in isolation before any second database connection is introduced. Production preflight must validate `/data`, file identity/size, SQLite header/integrity, runtime SQLite version, and supported schema before any creation, seeding, migration, listener, or replica start. Run pending migrations through an exclusive entrypoint after a consumed gate attestation; normal startup only asserts the expected version. Preserve the singleton-write pattern and make the version floor observable without leaking configuration secrets.

**Test scenarios:**

- Runtime query reports SQLite 3.51.3 or newer and production startup accepts it.
- A stubbed/fixture version below the floor makes production startup fail before migrations or requests.
- Missing, empty, corrupt, wrong-path, and old-schema production fixtures do not create/seed/replicate a replacement; a migration failure prevents app and Litestream startup.
- Successful migration commits exactly once and the prior rollback artifact is proven schema-compatible before promotion.
- Concurrent write/checkpoint stress and `db.backup()` activity leave `integrity_check` clean.
- Existing migrations, accounting operations, and API integration tests pass unchanged in business behavior.

**Verification:** `npm --prefix server test`, `npm run build`, and a production-like container/build log show Node 22 and the accepted SQLite version.

### U2 — Provision independent recovery infrastructure and the Railway gate

**Outcome:** Railway native schedules are enabled and AWS contains two protected recovery stores with least-privilege roles; deployments cannot begin without a verified manual Railway snapshot.

**Files:**

- Add `infra/aws/backup-stack.yaml` (or an equivalently reviewable IaC format) for the snapshot bucket, Litestream bucket, customer-managed KMS key, IAM policies/roles, lifecycle, versioning, Block Public Access, Object Lock, and alert/event plumbing.
- Add `scripts/railway-backup-gate.mjs` for Railway Public API snapshot creation, polling, timeout, capacity admission, and signed/single-use action attestation.
- Add `.github/workflows/deploy-production.yml` for snapshot-gated production deploys using repository/OIDC secrets without printing them.
- Add `docs/operations/railway-backups.md` for enabling/verifying daily, weekly, monthly schedules, the 50%-capacity limit, same-project restore constraints, newer-backup removal on restore, volume-wipe behavior, and the required off-site snapshot before Railway restore.
- Modify `README.md` and `railway.json` only where needed to name the controlled deploy path and remove misleading direct-deploy guidance.

**Approach:** Create fresh dedicated buckets because Object Lock/versioning properties are security boundaries. Use Governance mode initially and apply retain protections so rollback cannot delete buckets, schedule KMS-key deletion, or remove recovery evidence. The runtime snapshot role is write/encrypt-only; an external verifier is read-only; Litestream has only its required replica permissions; the restore role is separate. Bootstrap the first gated deployment with a manually verified snapshot and recorded ID, then disable immediate autodeploy/restrict dashboard deploys. The concurrency-locked workflow emits an attestation for the exact project/environment/volume/action/commit and only then triggers deployment; imports and migrations must atomically consume matching attestations.

**Test scenarios:**

- IaC policy tests show public access blocked, versioning/Object Lock enabled, SSE-KMS applied, and runtime principals denied read/decrypt/delete/retention bypass.
- Snapshot gate succeeds only after Railway reports a completed backup for the correct volume/environment.
- API failure, timeout, wrong volume/action/commit, stale/reused attestation, parallel workflow, and capacity-precheck failure each abort the mutation and emit a sanitized event.
- A workflow dry run proves deploy is unreachable if the gate job fails.
- Railway remains one replica, overlapping deploys are blocked, and a startup ownership/fencing test permits only one app-plus-Litestream pair to own `/data`.

**Verification:** AWS policy simulation plus bucket inspection, Railway dashboard evidence for all schedules, and one staging gated deployment demonstrate the intended order. Do not switch to Compliance mode in this unit.

### U3 — Implement verified, encrypted, immutable SQLite snapshots

**Outcome:** The live app produces at least one final committed disaster-recovery artifact per backup day through SQLite’s online backup API, with no overlapping normal run and only harmless immutable duplicates/orphans after ambiguous crashes.

**Files:**

- Add `server/backup/scheduler.js`, `server/backup/snapshot.js`, `server/backup/validate.js`, `server/backup/encryption.js`, `server/backup/s3.js`, `server/backup/alerts.js`, and `server/backup/manifest.js`.
- Add `server/cli/backup.js` for an authenticated/manual operator invocation that uses the same pipeline and serialization rules.
- Modify `server/database/migrate.js` and schema modules established in U1 for `backup_runs`/lease migrations and schema-version access.
- Modify `server/index.js` to start/stop the scheduler with the server lifecycle and expose admin-only, step-up-protected status/manual-trigger endpoints once U8 is active.
- Modify `server/package.json` and lockfile for AWS SDK/KMS, streaming crypto helpers if required, and validation dependencies.
- Add `server/test/backup.integration.test.js`, `server/test/backup-encryption.test.js`, and `server/test/backup-scheduler.test.js`.

**Approach:** Acquire a process mutex plus fenced persisted lease, then transition atomically through leased → snapshot-created → validated → encrypted → uploaded → committed. Create a mode-`0600` snapshot in a mode-`0700` private ephemeral directory using the exported live connection’s `await database.backup(destination)`, reopen read-only, and produce an encrypted validation report containing structural checks plus exact business invariants (contribution/payment/ledger identity and void state, allocation sums, referenced actors/families, non-voided income-minus-expense balance, valid settings JSON). Bind the canonical public envelope and encrypted report through AAD/KMS context. Upload immutable ciphertext/report/envelope objects and a final commit marker last; the PUT checksum response is runtime evidence and the external verifier performs read/retention checks. Cleanup runs in `finally`. Startup uses durable local run state—not S3 reads—to ensure at least one committed artifact per day; duplicates after ambiguous crashes are safe.

**Test scenarios:**

- Online writes during backup produce a valid, internally consistent snapshot.
- Two simultaneous manual/scheduled attempts result in one fenced owner; expired-owner finalization fails and a renewed owner can safely retry.
- Corruption, FK violation, wrong schema, or accounting sentinel mismatch prevents encryption/upload.
- Encryption round-trip succeeds only through the restore role fixture; wrong key/context/tag fails authentication.
- KMS, multipart upload, external verification, and alert-delivery failures are bounded, recorded, and leave no plaintext.
- Daily/monthly/annual keys are unique and apply the correct retention class without overwriting `latest`.
- Crashes after every upload/DB-commit boundary never publish a partial set; restart eventually creates at least one committed artifact and may leave only harmless immutable orphans/duplicates.
- One seeded violation for each business invariant blocks publication and later cutover recommendation.
- Disk-full during snapshot/encryption/upload does not fill the live volume, leaves the database writable, and removes temporary plaintext.

**Verification:** Integration tests use temporary SQLite/S3/KMS-compatible test doubles where appropriate, followed by one staging upload inspected by the external verifier for ciphertext-only contents, committed-set completeness, retention, checksum binding, and an external heartbeat. IAM simulation explicitly denies Railway `GetObject`, `HeadObject`, `DeleteObject`, retention bypass, and `kms:Decrypt`.

### U4 — Build safe restore tooling and split portable export from DR backup

**Outcome:** Recovery operators can validate/decrypt snapshots only into isolated paths, while administrators receive a deliberately redacted portable export that contains no authentication or recovery secrets.

**Files:**

- Add `server/backup/restore.js`, `server/backup/reconcile.js`, and `server/cli/restore.js`.
- Modify the existing backup/export routes in `server/index.js` to expose a versioned redacted export with step-up authorization and `no-store`.
- Add `docs/operations/sqlite-restore.md` and `docs/operations/restore-drill-evidence.md`.
- Add `server/test/restore.integration.test.js` and `server/test/redacted-export.integration.test.js`.

**Approach:** Restore requires the separate role, downloads only a final committed artifact set, authenticates the envelope/report/ciphertext binding, decrypts to a new non-existing path, opens read-only, and compares current checks against the encrypted source validation report. Reject `/data`, the current DB path, existing targets, symlink traversal, and routine force-overwrite. Define the versioned portable-export table/field allowlist before coding, including explicit include/pseudonymize/exclude decisions for family names, phones, addresses, member data, audit details, and free-text notes.

**Test scenarios:**

- A valid snapshot restores and reconciles into an isolated path with recorded recovery point/time.
- Invalid tag/checksum, missing manifest, schema mismatch, corrupt DB, and accounting mismatch fail closed.
- Attempts to restore to `/data`, the live path, an existing file, or a symlinked target are rejected.
- Redacted export omits password hashes, TOTP seeds, recovery-code hashes, session tokens/hashes, lockout metadata, backup credentials, and private filesystem paths.
- Tampering with run/tier/object identifiers, public envelope, checksum, schema version, KMS context, or encrypted validation report fails before recovery validation.
- A disposable cutover copy revokes captured sessions/challenges, advances the auth epoch, clears leases/interrupted runs, and rejects the pre-restore cookie.
- Export endpoint requires an active administrator, recent step-up, CSRF, allowed Origin, and returns `Cache-Control: no-store`.

**Verification:** A local fixture drill and staging AWS restore produce a completed evidence document without altering the source database.

### U5 — Add monitored Litestream continuous replication

**Outcome:** A single pinned Litestream 0.5 process continuously replicates the live SQLite database to a separate S3 bucket and supports tested latest/timestamp recovery.

**Files:**

- Add `Dockerfile` and `config/litestream.yml` with a pinned Litestream 0.5 release, singular `replica`, validation interval, tuned sync interval, `retention.enabled: false`, and `auto-recover: false`.
- Modify `railway.json` to use the reproducible container and start `litestream replicate -exec "node server/index.js"`.
- Add external Litestream metrics/status observation and integrate its sanitized result with the external monitor; do not infer replica health from child-process liveness.
- Extend `docs/operations/sqlite-restore.md` with latest, dry-run JSON, and timestamp restore procedures that always target new paths.
- Add `server/test/litestream-config.test.js` and a deployment smoke test fixture.

**Approach:** Introduce Litestream only after U1 passes and the daily snapshot restore gate is green. The container entrypoint runs production preflight and exclusive pending migrations first; only after success does it launch `litestream replicate -exec` while normal app startup asserts schema without migrating. Keep one fenced application writer, 5-second SQLite busy timeout, one Litestream instance, and no object-delete permission. Verify/document the minimum Litestream 0.5 read/list/KMS permissions and accept the residual confidentiality boundary separately from the write-only snapshot role. Monitor supported metrics/status externally and validate restore, not merely process or object presence.

**Test scenarios:**

- Container startup keeps app and Litestream in one lifecycle and fails visibly if required replication configuration is absent.
- Migration failure proves Litestream never starts; successful migration occurs exactly once before the second connection opens.
- Replica lag beyond threshold sends an external alert; normal lag produces a heartbeat/metric without secret values.
- `restore -dry-run -json` reports a viable plan.
- Latest restore and selected timestamp restore create fresh files, pass all U4 checks, and preserve/exclude known marker transactions as expected.
- Restore refuses an existing target without a force flag, and routine scripts never pass force.
- Application accounting writes remain correct while Litestream checkpoints and daily backup run.

**Verification:** A staging soak test runs normal writes, a daily snapshot, and Litestream together; latest/timestamp drills meet the five-minute RPO target and document actual RTO.

### U6 — Replace bearer JWTs with revocable cookie sessions and CSRF

**Outcome:** Browser authentication uses server-revocable opaque sessions, no token is accessible to JavaScript, and all mutations require session-bound CSRF and exact-origin checks.

**Files:**

- Replace bearer-token logic in `server/auth.js` with session creation, hashed lookup, idle/absolute expiry, rotation, revocation, and role/active-state checks; keep no long-lived JWT fallback after cutover.
- Modify `server/database/migrate.js` and schema modules established in U1 with session tables/indexes and cleanup migrations.
- Modify `server/index.js` with cookie parsing, login/session/logout/CSRF endpoints, Origin/Fetch Metadata middleware, exact environment-driven CORS, proxy/IP handling, and revocation hooks.
- Modify `src/api.ts` to use `credentials: 'include'`, hold CSRF only in memory, attach it to unsafe requests, erase the legacy localStorage key once, and handle 401/403 distinctly.
- Modify `src/auth/AuthContext.tsx` to restore/clear server sessions and support pre-authentication challenge states.
- Modify login UI under `src/dashboard/` as required by the existing route/component structure.
- Add `server/test/session-security.integration.test.js` and extend `server/test/api.integration.test.js`.

**Approach:** Generate at least 256 bits of session entropy, store only SHA-256 token hashes with user/expiry/revocation metadata, set `__Host-` cookie attributes in production and an explicit localhost-only development variant, rotate after authentication/step-up/privilege changes, and clear with identical attributes. Session rotation atomically returns/refreshes its bound CSRF proof; stale tabs receive a recoverable session-refresh response while unsafe concurrent requests are rejected. Protect all non-safe methods with CSRF plus exact Origin/Fetch Metadata checks. Use the KTD17 expand/contract release, an upgrade-required response, forced PWA/app-shell refresh, verified admin-device upgrades, and out-of-band break-glass before removing bearer acceptance.

**Test scenarios:**

- Production cookies have `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, no `Domain`; localhost behavior works without weakening production.
- Login rotates identifiers, logout clears/revokes, idle/absolute expiry work, and password/role/active/MFA changes revoke all relevant sessions.
- Missing, invalid, or session-mismatched CSRF and disallowed Origin reject every mutation; allowed same-origin and localhost preflight succeed.
- The browser bundle contains no live token persistence path and removes the old localStorage JWT after first load.
- A cached pre-cutover PWA receives upgrade-required behavior and cannot remain silently locked into bearer requests; verified admin devices refresh before JWT rejection.
- Disabled users and changed roles cannot continue through already issued sessions.

**Verification:** Server integration tests plus browser inspection show credentialed requests, memory-only CSRF, empty legacy token storage, and immediate revocation.

### U7 — Harden passwords, rate limiting, and durable account lockout

**Outcome:** Credential attacks are slowed without creating permanent denial-of-service, and new credentials use modern password hashing and policy.

**Files:**

- Add `server/security/passwords.js`, `server/security/rate-limit.js`, and `server/security/lockout.js`.
- Modify `server/database/migrate.js` and schema modules established in U1 with normalized account-throttle/lockout state and audit fields.
- Modify all login, create-user, change-password, and reset-password paths in `server/index.js`.
- Modify the relevant password forms under `src/dashboard/` for policy guidance and generic errors.
- Modify `server/package.json` and lockfile for Argon2id and breached/common-password validation implementation.
- Add `server/test/password-security.test.js` and `server/test/login-abuse.integration.test.js`.

**Approach:** Apply one shared validator to every password write path; allow 12–64+ characters including spaces/Unicode without arbitrary composition or periodic rotation. First ship and retain a rollback build that verifies both bcrypt and Argon2id without writing Argon2id. After compatibility is proven, enable OWASP-aligned Argon2id for new hashes and successful bcrypt rehashes. Never roll back to bcrypt-only code after the first Argon2id write. Perform constant-shape failure work, generic errors, IP/subnet limits, and persistent exponential temporary backoff.

**Test scenarios:**

- All creation/change/reset paths reject short/common/compromised passwords and accept valid long Unicode/passphrase input.
- Successful legacy bcrypt login upgrades to Argon2id without changing the user-visible login flow.
- Both active and retained rollback artifacts authenticate legacy and migrated hashes; the rollback artifact does not restore bearer-token auth.
- Unknown and known-user failures return the same response shape and perform comparable hash work.
- Repeated failures trigger progressive temporary delay/lockout, survive restart, do not become permanent, and reset per policy after valid authentication.
- Custom IP keys preserve safe IPv6 `/56` grouping and use the validated Railway proxy hop/IP.

**Verification:** Security tests cover policy, hash migration, restart-persistent throttling, generic responses, and proxy-derived client identifiers.

### U8 — Add mandatory administrator MFA, recovery, and step-up

**Outcome:** Administrators authenticate with a verified second factor, can recover without storing plaintext recovery material, and must re-prove identity for high-impact actions.

**Files:**

- Add `server/security/mfa.js`, `server/security/recovery-codes.js`, and `server/security/step-up.js`.
- Modify `server/database/migrate.js` and schema modules established in U1 with pending/verified encrypted TOTP state, last accepted counter, hashed recovery codes, enrollment timestamps, and audit events.
- Add MFA enrollment, challenge, recovery, status, reset/disable, and step-up routes to `server/index.js`.
- Add `src/dashboard/MfaChallenge.tsx`, `src/dashboard/MfaEnrollment.tsx`, and focused styling/components following the project’s existing dashboard conventions.
- Modify `src/api.ts` and `src/auth/AuthContext.tsx` for password-verified/MFA-required/authenticated states.
- Add `server/test/mfa.integration.test.js` and relevant frontend build/type coverage.

**Approach:** Encrypt TOTP secrets with an independent versioned AES-GCM key and user/factor AAD, while explicitly recognizing that this protects database copies—not a fully compromised runtime. Retain every required key version for the longest backup retention or define forced re-enrollment after recovery. Keep enrollment pending until first proof, persist the last accepted counter, and rate-limit attempts. Generate recovery codes, show once, hash and consume atomically, and notify/audit use. Account/MFA changes plus session revocation, recovery-code consumption plus transition, and TOTP-counter acceptance are each single SQLite transactions.

**Test scenarios:**

- Enrollment cannot activate or issue an authenticated admin session before the first valid code and recovery-code acknowledgement.
- Valid current code succeeds once; replay, excessive skew, invalid codes, and rate-limit excess fail.
- Recovery code is single-use and atomic under concurrent attempts; plaintext is never logged or returned again.
- MFA change/disable/reset requires password and current factor, revokes prior sessions, and emits a sanitized external/audit event.
- Export, backup trigger/status details, user/role, password, and MFA administration reject stale or absent step-up proof.
- Rollout grace state prevents accidental last-admin lockout, then enforcement rejects all unenrolled active administrators at the acceptance deadline.

**Verification:** Integration tests and a two-account staging exercise prove enrollment, recovery, session rotation, step-up, and anti-lockout administration.

### U9 — Apply HTTP, CORS, cache, and PWA hardening

**Outcome:** Browser and API responses have intentional transport/content/cache boundaries without breaking fonts, maps, the app shell, or offline behavior.

**Files:**

- Add `server/security/http.js` or focused middleware modules and modify `server/index.js` for Helmet, CSP report-only/enforce modes, HSTS/environment handling, no-store rules, MIME/referrer/frame/object/base/form protections, and removal of `x-powered-by`.
- Modify `vite.config.ts` to bypass `/api/**` in service-worker runtime caching and preserve only intended static/PWA caches.
- Add a CSP reporting endpoint or external integration that stores no report secrets in the primary database.
- Add/extend `server/test/http-security.integration.test.js` and PWA/browser verification coverage.

**Approach:** Enable non-CSP Helmet protections first. Deploy CSP report-only with sources grounded in the actual app (`self`, local assets, Google Fonts if still used, ArcGIS tiles, data/blob images, and current inline style constraints), resolve unexpected violations, then enforce. Disable localhost `upgrade-insecure-requests` and development HSTS; enable production HSTS only after proxy/HTTPS checks. Apply `no-store` narrowly to auth, user, accounting, audit, backup/export, MFA, session, and CSRF responses so hashed assets remain cacheable.

**Test scenarios:**

- Allowed production/same-origin requests succeed and unlisted origins fail; credentialed responses never use wildcard CORS.
- HTML, API, service worker, manifest, fonts, maps, and asset responses receive the intended distinct header/cache policy.
- Sensitive endpoints always return `no-store`; hashed Vite assets remain cacheable.
- Service worker never caches or replays `/api/**`, including offline after logout.
- CSP report-only captures required sources; enforced policy supports current app functionality and blocks an injected inline script/frame/object.
- HSTS and upgrade directives are absent in localhost development and correct behind validated production HTTPS.

**Verification:** Automated header tests and browser/PWA smoke tests cover online/offline login, logout, maps/fonts, dashboard mutations, and cached-asset behavior before CSP enforcement.

### U10 — Execute controlled rollout, recovery drills, and operational handoff

**Outcome:** The system is demonstrably recoverable and supportable; irreversible settings and Phase Two are decided from evidence rather than assumption.

**Files:**

- Add `docs/operations/backup-and-security-runbook.md`, `docs/operations/incident-recovery.md`, `docs/operations/quarterly-restore-checklist.md`, and a sanitized evidence template.
- Update `README.md` with architecture, required environment variables by purpose (names only), local test workflow, deploy gate, and operator links.
- Update production configuration/IaC/workflow files from U2-U9 with confirmed alert destination, annual retention, custodian, maintenance window, and secret rotation dates.

**Approach:** Use explicit stop/go promotion gates and observation windows: infrastructure/policies before runtime credentials; seven successful snapshots plus one restore before Litestream; Litestream soak plus timestamp restore before auth changes; session/PWA rehearsal plus two verified break-glass operators before JWT rejection; a rollback-compatible dual-hash release before Argon2id writes; two enrolled recovery-capable admins before MFA enforcement; reviewed CSP reports before enforcement. Freeze unrelated deployments during each dwell period. Any failed gate pauses promotion. Preserve recovery infrastructure across every application rollback. Rotate credentials create-new → verify → switch → observe → revoke-old. A time-limited, audited, out-of-band break-glass path requires strong operator authentication and preferably two-person approval and never re-enables localStorage bearer auth.

**Test scenarios:**

- Seven-day snapshot observation has no missed/duplicate runs and dead-man monitoring fires when one success is intentionally withheld.
- Corrupt snapshot, KMS failure, S3 failure, Railway gate failure, Litestream lag, and failed drill each reach the selected external destination.
- Full recovery drill meets validation criteria and records actual RPO/RTO without touching `/data`.
- Session migration invalidates old JWTs at the planned window; admins can enroll/recover without leaving dual-auth fallbacks.
- Secrets/log/export scan finds no credential, TOTP, recovery, token, password-hash, or private-key leakage.
- Phase Two review records one of: remain on hardened SQLite with rationale, or create a separate PostgreSQL/PITR migration plan with cutover/reconciliation requirements.
- Baselines and stop thresholds are recorded for API errors, SQLite busy/locked events, accounting-write latency, CPU/memory, volume and temp headroom, backup duration, and replica lag; each newly added layer can be disabled independently if its threshold is exceeded.
- Live restore requires two distinct approvals, a fresh off-site capture of current/damaged state, a write freeze, explicit service cutover steps, and abort on any reconciliation difference; drill success alone grants no cutover authority.

**Verification:** Named owners sign the operational checklist for Railway/deploy, AWS/KMS, backup alerts, Litestream lag, auth/MFA incidents, quarterly drills, and live cutover; each alert has an acknowledgment/escalation deadline. Railway/AWS evidence is attached outside the repository without secrets, decrypted drill data/evidence is redacted and destroyed by deadline, and all Definition of Done gates below are green.

## Verification Contract

### Automated gates

- `npm --prefix server test` passes unit/integration coverage for migrations, backup, encryption, restore, session, CSRF, password, lockout, MFA, headers, export, and Litestream configuration.
- `npm run build` passes TypeScript and Vite/PWA generation after the frontend auth-state changes.
- IaC validation and AWS policy simulation prove required allows and explicit denies for runtime, Litestream, and restore roles.
- Container build/smoke test proves pinned Node, SQLite ≥3.51.3, pinned Litestream, `/data` resolution, app child lifecycle, and health behavior.
- Secret scanning covers tracked files, built frontend assets, manifests, fixture output, logs, and redacted exports.

### Integration and failure gates

- Online write + backup + Litestream concurrency test completes with clean integrity/FK checks and correct accounting totals.
- Every snapshot pipeline failure point is injected; no failed artifact advances, no plaintext remains, and external notification is observable.
- Session/CSRF suite enumerates every mutating route and proves it rejects missing session, CSRF, step-up where applicable, and disallowed Origin.
- MFA suite proves enrollment proof, replay prevention, skew boundary, rate limiting, one-use recovery, reset authorization, and revocation.
- Browser/PWA test proves login, refresh, mutations, logout, offline behavior, service-worker API bypass, and no browser-readable auth token.

### Production/staging evidence gates

- Railway production volume `/data` identity and all three native schedules are recorded; a staging deploy proves snapshot-before-trigger ordering and abort behavior.
- Snapshot bucket inspection confirms versioning, Object Lock Governance, Block Public Access, SSE-KMS, per-tier retention, CloudTrail visibility, and runtime-deny boundaries.
- At least one daily artifact is restored through the separate role, and a Litestream latest plus timestamp restore passes U4 reconciliation.
- External alert destination receives explicit failures and the missing-heartbeat/dead-man alert.
- CSP reports are reviewed before enforcement; enforcement produces no functional regressions in the supported browser/PWA flows.

### Recovery validation invariants

- `PRAGMA integrity_check` returns exactly one row containing `ok`.
- `PRAGMA foreign_key_check` returns zero rows.
- Runtime and restored schema/migration version is supported by the recovery tool.
- Critical table counts, accounting income/expense/balance aggregates, and expected audit/sentinel records reconcile to the chosen recovery point.
- Restore target is isolated, non-existing, outside `/data`, and never opened for application writes during validation.

## Definition of Done

- R1-R15 have traceable implementation and passing verification; R16 is explicitly recorded as deferred or promoted into a new Phase Two plan.
- U1-U10 are complete in dependency order with their stated automated and operational evidence.
- Railway daily/weekly/monthly schedules and the real pre-change snapshot gate are active.
- Immutable encrypted daily snapshots and separate Litestream replication both run with least privilege and external monitoring.
- One snapshot restore and one Litestream timestamp restore have succeeded in isolation and produced RPO/RTO evidence.
- Production auth uses only opaque secure cookies plus CSRF; legacy browser JWT storage and server bearer acceptance are removed.
- All active administrators have working MFA/recovery, and sensitive actions enforce recent step-up.
- Password, lockout, CORS, headers, CSP, cache, PWA, export, secret, and audit boundaries meet their acceptance examples.
- Runbooks name ownership, escalation, restore/cutover approval, quarterly drill cadence, and safe rollback.
- No irreversible Compliance retention is enabled until retention policy is confirmed and a restore drill passes.

## Risks and Mitigations

| Risk | Consequence | Mitigation / rollback |
|---|---|---|
| SQLite native upgrade incompatibility | Build or runtime outage | Isolate U1, pin Node/toolchain, run full suite/container smoke test, retain prior deploy artifact; do not add Litestream until green. |
| Litestream checkpoint contention or duplicate process | Write latency/corruption exposure | One instance, one app writer, busy timeout, pinned safe SQLite, staging soak, lag monitoring; disable Litestream while daily snapshots remain active. |
| Object Lock misconfiguration | Unexpected cost or unrecoverable retention mistake | Fresh bucket, Governance first, per-object tier retention, IaC review/policy simulation; Compliance only after owner approval and drill. |
| Runtime credential compromise | Backup deletion/read or KMS abuse | Separate roles/buckets, writer has no read/decrypt/delete/admin, restore role outside Railway, CloudTrail/alerts, rotate/seal credentials. |
| In-app scheduler outage | Missed daily backup | Persisted lease/catch-up, bounded retries, external heartbeat, independent dead-man monitor, Railway native backups and Litestream remain separate layers. |
| Deployment gate bypass | Migration/deploy begins without fresh snapshot | Disable immediate autodeploy, protect controlled workflow/environment, document emergency procedure, alert/audit every gate and deploy correlation. |
| Cookie/CSRF cutover locks out admins | Administrative outage | Staging rehearsal, bounded maintenance window, two verified admins/recovery paths, explicit legacy-session invalidation, documented rollback that does not re-enable localStorage long term. |
| MFA secret or recovery leakage | Account takeover | Independent encryption key, hashed recovery codes, no logging, one-time display, rate limits, replay prevention, session revocation and out-of-band notification. |
| CSP/PWA cache regression | Broken UI or stale private data | Report-only first, route-specific no-store, explicit `/api/**` bypass, browser/offline tests, reversible CSP enforcement flag. |
| Restore tool damages live data | Permanent loss during recovery | Separate restore role/environment, hard target denylist, no routine force, read-only validation, human-approved cutover only. |
| Alert sink shares failure domain | Silent outage | Destination and credentials outside primary DB/Railway where practical; dead-man checks missing success, not only emitted failures. |
| Unsettled annual retention | Legal/cost mismatch | Default to minimum three annual Governance objects; owner confirms jurisdiction/policy before longer or Compliance retention. |

## Operational Notes

- Treat Railway backups as fast local recovery, not disaster recovery. Before any Railway restore, create/verify an off-site snapshot because restoring can remove newer Railway backups.
- Never casually copy `data.sqlite`; WAL state may be active. All application snapshots use `db.backup()` and all Litestream recovery uses its restore command into a new path.
- Railway manual backups are constrained by volume capacity; monitor volume use and temporary workspace headroom.
- Keep separate credentials for snapshot writing, Litestream, restore/decrypt, alert delivery, session hashing, MFA encryption, and administrative infrastructure changes.
- The snapshot writer should have no ordinary download capability. Restoration is an explicit operator action through a separately audited role.
- Quarterly drills should alternate recovery sources and include at least one timestamp-selection exercise. Record recovery point, start/end time, validation results, deviations, and follow-up owner.
- Phase Two PostgreSQL planning must include reconciliation of counts, monetary aggregates, audit history, timestamps, keys/sequences, a final SQLite online snapshot, a write freeze, rollback criteria, and proof that PITR coverage has begun after its first base backup.

## Sources and References

### Repository grounding

- `server/db.js` — SQLite path resolution, WAL configuration, singleton connection, and synchronous startup migrations.
- `server/index.js` — current wildcard CORS, login/password/user administration, and all-table JSON export.
- `server/auth.js` — current bearer JWT authentication and fallback secret behavior.
- `src/api.ts` and `src/auth/AuthContext.tsx` — current `localStorage` JWT lifecycle and Authorization headers.
- `vite.config.ts` — current PWA/service-worker configuration.
- `railway.json` — current Railpack build and direct Node start command.
- `server/test/api.integration.test.js` and `server/test/migrations.integration.test.js` — current server test conventions.

### Primary external references

- [SQLite WAL advisory and fixed-version boundary](https://sqlite.org/wal.html)
- [SQLite Online Backup API](https://www.sqlite.org/backup.html)
- [better-sqlite3 backup API](https://github.com/WiseLibs/better-sqlite3/blob/master/docs/api.md)
- [Railway volume backups](https://docs.railway.com/volumes/backups)
- [Railway volume Public API](https://docs.railway.com/integrations/api/manage-volumes)
- [AWS KMS GenerateDataKey](https://docs.aws.amazon.com/kms/latest/APIReference/API_GenerateDataKey.html)
- [Amazon S3 Object Lock](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html)
- [Amazon S3 Object Lock considerations](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock-managing.html)
- [Litestream configuration](https://litestream.io/reference/config/)
- [Litestream restore](https://litestream.io/reference/restore/)
- [Litestream Docker deployment](https://litestream.io/guides/docker/)
- [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
- [OWASP CSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
- [OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
- [OWASP Multifactor Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html)
- [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- [NIST SP 800-63B-4 authentication guidance](https://pages.nist.gov/800-63-4/sp800-63b/authenticators/)
- [Helmet reference](https://helmetjs.github.io/)
- [Railway PostgreSQL PITR](https://docs.railway.com/volumes/point-in-time-recovery)
