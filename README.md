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

On the API's first start it prints a seeded admin login. Local development defaults to
`admin` / `admin123`; set `ADMIN_USERNAME`, `ADMIN_PASSWORD`, and `JWT_SECRET` before
the first production start. By default SQLite lives at `server/data.sqlite`; production
must set `DB_PATH` to a persistent mounted path (see [Production data safety](#production-data-safety)).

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
"ড্যাশবোর্ড"). Backend: `server/` — Express + SQLite (better-sqlite3) + bcrypt + JWT.

- **Auth:** username/password (no email). JWT in `localStorage`, 12h expiry.
- **Roles:** `admin` manages users and protected accounting records; `editor` can perform
  permitted day-to-day data entry. Last active admin can't be demoted/disabled (lockout guard).
- **Tabs:** Overview, Transactions, Families, Prayer times, Users, and Audit.
- **Overview:** live balance, current-period income and expenses, contribution collection,
  outstanding dues, overdue families, recent activity, and date/period filtering.
- **Transactions:** dated income and expense entry, editing, filtering, and reporting.
- **Families:** family and household-member records, recurring dues, payments, history,
  receipts, CSV import/export, and internal reminder logging.
- **Users:** admin-only dashboard access management (create users, set role,
  activate/deactivate, reset password).
- **Audit:** records protected accounting changes for accountability.
- Public **Accounts** page + **Home** prayer times now read from the API (live shared data).

API: `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/password`;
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

Family names, member details, payment allocations, receipts, and reminder notes are private
dashboard data. The public ledger omits those identities, while public finance totals still
include every non-voided cash transaction. Reminder logging is an internal record only—it
does not send SMS or email.

Admins can export family/accounting data as CSV, print payment receipts, download JSON
backups, and use the audit view to see who changed protected records.

## Production data safety

SQLite is safe for this deployment only when the database file is stored on a persistent
Railway volume. The repository cannot declare that volume in `railway.json`; configure it in
the Railway dashboard for the same service that runs the API:

1. Add a Railway volume and mount it at `/data`.
2. Set `DB_PATH=/data/data.sqlite` in the service variables.
3. Set a long random `JWT_SECRET`, plus non-default `ADMIN_USERNAME` and
   `ADMIN_PASSWORD`, **before the first production start**. The bootstrap admin variables
   create the initial account in a new database; they do not replace an existing admin.
4. Deploy, create a small test record, restart/redeploy the service, and confirm the record
   remains before entering real accounting data.
5. Enable Railway daily, weekly, and monthly volume backups and use the snapshot-gated
   production workflow before deployments, schema changes, and imports. Follow the
   [Railway backup and production gate runbook](docs/operations/railway-backups.md).

The repository includes reviewable AWS recovery infrastructure at
`infra/aws/backup-stack.yaml`. It prepares separate immutable snapshot and Litestream
stores, least-privilege runtime identities, external verification/recovery roles, CloudTrail
visibility, and configurable alert/dead-man plumbing. The template creates no access keys,
alert subscriptions, or live cloud resources by itself. Do not treat the browser JSON export
as a disaster-recovery backup.

Do not point `DB_PATH` at the repository or another ephemeral filesystem path in production.
A deployment can replace ephemeral files even when the application itself starts normally.

## i18n

`src/i18n.ts` holds all Bangla copy plus `toBn` (digit conversion), `formatTk`
(৳ + South-Asian lakh grouping), `formatDateBn`, `formatMonthBn`.
