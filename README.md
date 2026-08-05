# সোনারগাঁও সরকারবাড়ী জামে মসজিদ — Website & Accounting System

Mobile-first React app for Sonargaon Sarkarbari Jame Masjid. UI is fully in **Bangla** (Hind Siliguri
font) with **Bengali numerals**; Qur'anic / decorative titles stay in **Arabic**
(Amiri + Scheherazade New). Rebuilt faithfully from the original design export.

## Run

Two processes — the API and the web app.

```bash
# 1) backend API (terminal A)
cd server && npm install && npm start      # http://localhost:3001

# 2) web app (terminal B)
npm install
npm run dev                                # http://localhost:5173  (proxies /api → 3001)
npm run build                              # typecheck + production build → dist/
```

Local development can seed a disposable admin account. Production never creates, seeds, or
silently replaces a missing database: it fails closed unless `DB_PATH` points to the existing,
valid SQLite database on the Railway volume. See [Production data safety](#production-data-safety).

## Screens

- **হোম (Home)** — Bismillah hero, prayer times, management committee, guidelines, contact.
- **কার্যক্রম (Activities)** — regular programs + featured expansion project.
- **হিসাব (Accounts)** — the accounting system (see below).
- **দান করুন (Donate)** — amount presets and bKash details with copy.

Responsive: single-column phone frame with a bottom tab bar below `860px`; full-width
multi-column layout with a top nav above it (pure CSS `@media`, see `src/styles.css`).

## Accounting

The Accounts screen filters the transaction ledger by:

- **Type** — সব / অনুদান (income) / ব্যয় (expense)
- **Range** — সব সময় / মাস (month) / নির্দিষ্ট তারিখ (single date) / কাস্টম সীমা (from–to)
- **Search** — matches description, source/donor, or category

Filtered totals (income / expense / net) and a result count recompute live.

### Data layer

- `server/` and SQLite are the source of truth for live transactions, community
  contributions, prayer times, dashboard users, and audit history.
- `src/data/transactions.ts` — fallback/demo transaction data and the shared `Txn` shape.
- `src/data/filterTxns.ts` — pure `matchesFilter` / `totalsOf` / `applyFilter`. Framework-free,
  so the same logic works server-side later.
- `src/data/content.ts` — static public-site content such as committee members, activities,
  donation methods, and display copy. Committee members here are not community family records.

## Dashboard

Behind login at `/login` → `/dashboard`. Reached from the public menu ("লগইন" /
"ড্যাশবোর্ড"). Backend: `server/` — Express + SQLite (better-sqlite3) with revocable
server-side sessions.

- **Auth:** username/password (no email), opaque `HttpOnly` cookie sessions, in-memory
  session-bound CSRF proofs, durable throttling/lockout, and administrator TOTP MFA.
- **Roles:** `admin` manages users and protected accounting records; `editor` can perform
  permitted day-to-day data entry. Last active admin can't be demoted/disabled (lockout guard).
- **Tabs:** Overview, Transactions, Families, Billing documents, Prayer times, Users, and Audit.
- **Overview:** live balance, current-period income and expenses, contribution collection,
  outstanding dues, overdue families, recent activity, and date/period filtering.
- **Transactions:** dated income and expense entry, editing, filtering, and reporting.
- **Families:** family and household-member records, recurring dues, payments, history,
  receipts, CSV import/export, and internal reminder logging.
- **Users:** admin-only dashboard access management (create users, set role,
  activate/deactivate, reset password).
- **Audit:** records protected accounting changes for accountability.
- **Billing documents:** administrators can upload, search, download, annotate, date, and delete
  PDF/image receipts and invoices. Files are private and every metadata or storage change is audited.
- Public **Accounts** page + **Home** prayer times now read from the API (live shared data).

API: `POST /api/auth/login`, `GET /api/auth/session`, `POST /api/auth/logout`,
MFA enrollment/challenge/step-up routes, and `POST /api/auth/password`;
`GET/POST/PATCH /api/users` (admin); transaction, family, contribution, report, backup,
and audit APIs (protected as appropriate); `GET /api/prayer-times` (public), `PUT` (auth).

### Families and recurring contributions

Dashboard users and community families are intentionally separate:

- A **dashboard user** is a staff login with an `admin` or `editor` role.
- A **family** is a community household and can contain one or more members. Family members
  do not receive dashboard access merely because they are recorded in the community list.

Each family can have a monthly or annual contribution plan with an expected amount and start
date. A family payment may be partial, cover one period, or cover multiple periods. Recording
a received payment creates a linked income entry in the cash ledger; generating an expected
due does not count as cash income. This keeps expected contributions separate from money
actually received.

Member details, payment allocations, receipts, and reminder notes are private dashboard data.
Family চাঁদা itself is public: each received payment appears in the public ledger next to
general donations, filterable via the পারিবারিক চাঁদা / অন্যান্য লেনদেন chips, and the public
roster already publishes every household's name and paid total. Public finance totals include
every non-voided cash transaction, so the listed rows add up to the balance shown above them.
Reminder logging is an internal record only—it does not send SMS or email.

Admins can export CSV reports, print payment receipts, create a step-up-protected portable
pseudonymized JSON export, and use the audit view to see who changed protected records. The
portable export is not a complete disaster-recovery backup.

## Production data safety

SQLite is safe for this deployment only when the database file is stored on a persistent
Railway volume. The repository cannot declare that volume in `railway.json`; configure it in
the Railway dashboard for the same service that runs the API:

1. Mount the dedicated Railway volume at `/data` and set `DB_PATH=/data/data.sqlite`.
   Billing documents are stored under `/data/billing-documents` by default; set
   `BILLING_DOCUMENTS_DIR` only when a different persistent path is required.
   Railway volume backups cover both metadata and files. Litestream and encrypted SQLite
   snapshots cover document metadata only, so they are not a complete document-vault restore.
2. Keep exactly one service replica. The container holds a full-lifecycle advisory lock and
   starts only after production preflight and exclusive migrations succeed.
3. Enable Railway daily, weekly, and monthly volume backups and use the snapshot-gated
   production workflow before deployments, schema changes, and imports. Follow the
   [Railway backup and production gate runbook](docs/operations/railway-backups.md).
4. Run encrypted daily snapshots and Litestream with separate AWS identities and separate
   S3/KMS stores. Never configure generic AWS credentials in Railway.
5. Prove both encrypted-snapshot and Litestream timestamp recovery into isolated paths before
   relying on them. Never casually copy the live SQLite/WAL files.

The reviewable AWS stack at `infra/aws/backup-stack.yaml` defines immutable snapshot and
Litestream stores, separate snapshot/replication/alert identities, external verifier/recovery
roles, CloudTrail, SNS, and a gated dead-man alarm. Governance Object Lock is intentional;
Compliance mode remains disabled until policy approval and restore evidence exist.

Do not point `DB_PATH` at the repository or another ephemeral filesystem path in production.
A deployment can replace ephemeral files even when the application itself starts normally.

### Production variables by purpose

Configure values in the deployment secret store; only names belong in the repository.

- Runtime/database: `NODE_ENV`, `DB_PATH`, `BILLING_DOCUMENTS_DIR`, `RAILWAY_VOLUME_MOUNT_PATH`, `PORT`,
  `TRUST_PROXY_HOPS`, `APP_ORIGIN`, `ALLOWED_ORIGINS`.
- Sessions/auth rollout: `SESSION_CSRF_SECRET`, `SESSION_IDLE_TTL_SECONDS`,
  `SESSION_ABSOLUTE_TTL_SECONDS`, `AUTH_ACCEPT_LEGACY_BEARER`, `JWT_SECRET`,
  `PASSWORD_ARGON2_WRITES`.
- MFA/export: `MFA_ENFORCEMENT_MODE`, `MFA_KEYRING_JSON`, `MFA_ACTIVE_KEY_VERSION`,
  `MFA_ISSUER`, `STEP_UP_TTL_SECONDS`, `PORTABLE_EXPORT_PSEUDONYM_KEY`.
- Encrypted snapshots: `BACKUP_ENABLED`, `BACKUP_AWS_ACCESS_KEY_ID`,
  `BACKUP_AWS_SECRET_ACCESS_KEY`, `BACKUP_S3_BUCKET`, `BACKUP_KMS_KEY_ID`,
  `BACKUP_S3_KMS_KEY_ID`, `BACKUP_TEMP_ROOT`.
- Litestream: `LITESTREAM_REPLICA_URL`, `LITESTREAM_AWS_ACCESS_KEY_ID`,
  `LITESTREAM_AWS_SECRET_ACCESS_KEY`, `LITESTREAM_MAX_LAG_SECONDS`,
  `LITESTREAM_MONITOR_INTERVAL_MS`.
- Alerts/HTTP: `ALERT_AWS_ACCESS_KEY_ID`, `ALERT_AWS_SECRET_ACCESS_KEY`,
  `ALERT_AWS_REGION`, `BACKUP_ALERT_SNS_TOPIC_ARN`, `BACKUP_CLOUDWATCH_NAMESPACE`,
  `BACKUP_ALERT_WEBHOOK_URL`, `CSP_MODE`, `HTTPS_ENFORCED`.

Start MFA in `grace`, CSP in `report-only`, and bearer compatibility in the explicit expand
phase. Move to required/enforced/cookie-only only after the corresponding rollout gates in the
operations runbook are signed off.

## Verification and operations

```bash
npm --prefix server test
npm run test:infra
npm run build
```

- [Backup and security operations](docs/operations/backup-and-security-runbook.md)
- [Incident recovery](docs/operations/incident-recovery.md)
- [SQLite and Litestream restore](docs/operations/sqlite-restore.md)
- [Quarterly restore checklist](docs/operations/quarterly-restore-checklist.md)

## i18n

`src/i18n.ts` holds all Bangla copy plus `toBn` (digit conversion), `formatTk`
(৳ + South-Asian lakh grouping), `formatDateBn`, `formatMonthBn`.
