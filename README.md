# সোনারগাঁও আন-নূর জামে মসজিদ — Website & Accounting System

Mobile-first React app for An-Nur Masjid. UI is fully in **Bangla** (Hind Siliguri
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

On the API's first start it prints a seeded admin login (default `admin` / `admin123`
— override with `ADMIN_USERNAME` / `ADMIN_PASSWORD`, and set `JWT_SECRET` in production).
The SQLite file lives at `server/data.sqlite`.

## Screens

- **হোম (Home)** — Bismillah hero, prayer times, management committee, guidelines, contact.
- **কার্যক্রম (Activities)** — regular programs + featured expansion project.
- **হিসাব (Accounts)** — the accounting system (see below).
- **দান (Donate)** — amount presets, bank + bKash details with copy.

Responsive: single-column phone frame with a bottom tab bar below `860px`; full-width
multi-column layout with a top nav above it (pure CSS `@media`, see `src/styles.css`).

## Accounting

The Accounts screen filters the transaction ledger by:

- **Type** — সব / অনুদান (income) / ব্যয় (expense)
- **Range** — সব সময় / মাস (month) / নির্দিষ্ট তারিখ (single date) / কাস্টম সীমা (from–to)
- **Search** — matches description, source/donor, or category

Filtered totals (income / expense / net) and a result count recompute live.

### Data layer (phase 1 = mock)

- `src/data/transactions.ts` — the seed ledger (`Txn[]`) + `availableMonths()`. **Single
  source of truth.** Phase 2 swaps this array for a DB/API call; the `Txn` shape is stable.
- `src/data/filterTxns.ts` — pure `matchesFilter` / `totalsOf` / `applyFilter`. Framework-free,
  so the same logic works server-side later.
- `src/data/content.ts` — non-ledger content (prayers, members, donors, activities, headline figures).

## Dashboard (phase 2 — built)

Behind login at `/login` → `/dashboard`. Reached from the public menu ("লগইন" /
"ড্যাশবোর্ড"). Backend: `server/` — Express + SQLite (better-sqlite3) + bcrypt + JWT.

- **Auth:** username/password (no email). JWT in `localStorage`, 12h expiry.
- **Roles:** `admin` manages users + logs data; `editor` logs data + prayer times only.
  Last active admin can't be demoted/disabled (lockout guard).
- **Tabs:** লেনদেন (transaction CRUD), নামাজের সময় (edit prayer times + Jumu'ah),
  ব্যবহারকারী (admin-only: create users, set role, activate/deactivate, reset password).
- Public **Accounts** page + **Home** prayer times now read from the API (live shared data).

API: `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/password`;
`GET/POST/PATCH /api/users` (admin); `GET/POST/PATCH/DELETE /api/transactions`
(GET public, writes require auth); `GET /api/prayer-times` (public), `PUT` (auth).

### Not yet built (phase 3 ideas)

Audit log of who changed what, donor/committee-member management from the dashboard,
CSV/PDF export of a filtered ledger, deploy config.

## i18n

`src/i18n.ts` holds all Bangla copy plus `toBn` (digit conversion), `formatTk`
(৳ + South-Asian lakh grouping), `formatDateBn`, `formatMonthBn`.
