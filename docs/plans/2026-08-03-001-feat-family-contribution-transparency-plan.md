---
title: Family Contribution Filtering, Metrics, and Public Transparency - Plan
type: feat
date: 2026-08-03
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
execution: code
product_contract_source: ce-plan-bootstrap
---

# Family Contribution Filtering, Metrics, and Public Transparency

## Goal Capsule

Make every household's contribution status visible and filterable — to the committee in the dashboard, and to the whole mohalla on the public website. Done when an anonymous visitor can open the public site, see all 132 households with their phone number, tier, and paid/partial/unpaid status, filter that list, read five contribution metrics, and open any household to see its recorded payments — with the same numbers the committee sees in the dashboard.

**Authority hierarchy.** Product behavior follows the Requirements (R-IDs). Implementation mechanism follows the Key Technical Decisions (KTD-IDs) within their cited R constraints. Where a unit's Approach appears to disagree with either, the R or KTD wins.

**Execution profile.** Server units are covered by the existing `node --test` suite and should be proven there. The frontend has no test runner, so frontend units are proven by typecheck, build, and the browser verification scenarios each unit names. Do not add a frontend test runner as part of this work.

**Stop conditions.** Stop and surface a blocker if: recorded payment data turns out to be needed on the public detail view in a shape `contribution_payments` cannot supply; the shared metrics extraction would change any number `/api/overview` currently returns; or publishing a field would expose an internal identity (staff username, void reason) that the allowlist in R13 does not already exclude.

**Tail ownership.** This plan covers implementation only. Deploying to production and backfilling phone numbers are separate work.

---

## Product Contract

### Summary

Add contribution-status, tier, and house filtering to the admin families page, and publish the family roster with per-household payment status on the public site. Five metric views — collection progress, status breakdown, by tier, by house, and collection over time — render on both surfaces from one shared server-side computation.

### Problem Frame

The committee has 132 households on two contribution tiers (৳১২০০ and ৳৭০০), spread across four paras. The dashboard lists them but offers no way to answer the questions collection work actually turns on: who has not paid, which tier is lagging, which para needs a collector. The admin list filters only by active/inactive/overdue.

The mohalla has no visibility at all. Family contributions are deliberately written to the ledger as `visibility: 'private'` ([server/index.js](../../server/index.js), payment recording), so the public হিসাব screen shows general income and expenses but nothing about households. The committee wants that reversed: full transparency, including phone numbers, so the roster doubles as a community contact list.

Payment recording, the ledger, and family CRUD already work. What is missing is the reading, filtering, and summarising of what is already stored.

### Key Decisions

- KD1. Per-family payment status is published publicly, by name, including households that have not paid (session-settled: user-directed — chosen over an aggregates-only page and a paid-only honour roll: the committee wants complete transparency for the mohalla, and named non-payment is accepted as a consequence). Governs R10, R11, R12.
- KD2. Phone numbers are published alongside each household (session-settled: user-directed — chosen over withholding them: the roster doubles as a community phone directory, and households frequently lack each other's numbers). Governs R10.

### Requirements

**Admin filtering**

- R1. The admin families list filters by contribution status across all five states the accounting layer already derives: paid, partial, unpaid, overdue, and not-yet-due.
- R2. The admin families list filters by contribution tier, with tier options derived from the stored amounts rather than hardcoded to ৳১২০০ and ৳৭০০.
- R3. The admin families list filters by house, with house options derived from stored addresses.

**Metrics**

- R4. Collection progress reports expected, collected, and outstanding totals plus percent collected for the selected year.
- R5. Status breakdown reports household counts per contribution status.
- R6. Tier breakdown reports expected, collected, outstanding, and household count split by contribution amount.
- R7. House breakdown reports the same figures split by house.
- R8. Collection over time reports cumulative amount collected by month within the selected year.
- R9. Metrics render meaningfully when no payments exist — zero totals and empty series, never a division error or a blank panel.

**Public surface**

- R10. A public page lists every active household with code, name, head name, phone, house, tier amount, amount paid, outstanding, and status, without authentication.
- R11. The public page offers the same status, tier, house, and text-search filters as the admin page, and renders the same five metrics.
- R12. Selecting a household on the public page shows its recorded payments with date, amount, method, and reference.
- R13. Public responses are built from an explicit field allowlist and exclude family notes, the staff member who received a payment, void reasons, idempotency request keys, and ledger transaction ids.
- R14. Public and admin figures derive from one shared computation, so the two surfaces cannot report different numbers for the same year.

**Discovery control**

- R15. A robots policy excludes the public family page from search-engine indexing.

### Scope Boundaries

- Payment recording, voiding, and allocation remain untouched — this work only reads what those flows write.
- The public হিসাব ledger screen and its filters are untouched.
- Family create, edit, delete, and CSV import are untouched.
- The `visibility: 'private'` marking on family-contribution ledger rows stays as-is; the public family page reads `contribution_payments` directly rather than surfacing those ledger rows.
- Inactive families are excluded from the public list. They remain visible in the admin list under the existing inactive filter.

#### Deferred to Follow-Up Work

- Backfilling phone numbers for the 132 imported households. The public page renders an empty phone cell until then.
- Rate limiting the public read endpoints. Worth doing as general hygiene, but out of scope here.
- A frontend test runner. Its absence is a real gap (see Risks), but introducing one is its own decision.
- Structuring house/para as a column instead of free text in `address`.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Dedicated public endpoints with an explicit field allowlist**, rather than making `/api/families` work unauthenticated with reduced fields. A shared handler fails silently in the wrong direction: someone adds a column for the admin UI and it ships to the public site unnoticed. A separate handler that must name every published field makes the exposure surface reviewable in one place. Instantiates KD1 and KD2; cites R10, R13.
- KTD2. **One shared metrics module, consumed by both surfaces.** Extract the aggregation into a pure module over already-loaded rows and call it from both the admin and public endpoints. R14 is otherwise unenforceable — two implementations of "percent collected" drift the first time a rounding rule changes. Cites R4-R9, R14.
- KTD3. **Hand-written SVG chart components, no charting library.** The current bundle is 131 KB gzipped; Recharts and its d3 dependencies would add roughly 150 KB, more than doubling what a villager downloads over mobile data. The app also ships zero charting dependencies today and is styled entirely with inline styles against the `src/theme.ts` palette, which a library would not match. The five charts needed here — a progress bar, a donut, two grouped bar charts, one line — are simple enough to draw directly. Cites R4-R8.
- KTD4. **A fifth public tab rather than a section inside হিসাব.** [src/screens/Accounts.tsx](../../src/screens/Accounts.tsx) already carries its own filter bar, its own totals, and a transaction-month time axis; the family data needs a different filter set and a contribution-year axis. Stacking both on one mobile screen means two independent filter systems and a long scroll past the ledger. Cites R10.
- KTD5. **Robots exclusion via a static `robots.txt`.** `express.static(DIST_DIR)` already serves everything Vite copies from `public/`, so a static file needs no server change. It controls discovery only — anyone with the link still reads the page. Cites R15.
- KTD6. **Reuse `familyPeriods` and `summarizePeriods` for status; do not re-derive it.** [server/accounting.js](../../server/accounting.js) already produces the five status values from expected, paid, and due date. The filters in R1 and the breakdown in R5 consume that output rather than recomputing thresholds. Cites R1, R5.

### Assumptions

These three were defaulted rather than confirmed. Each is cheap to reverse; flag any that is wrong before implementation starts.

- KTD3 (hand-written SVG over a library) was proposed with the bundle-size trade-off surfaced but not explicitly chosen.
- KTD4 (fifth tab over a section inside হিসাব) runs against a stated preference for হিসাব. The reasoning is in KTD4; the alternative is a `লেনদেন | পরিবার` toggle inside the existing screen.
- KTD5 (block crawlers) is the conservative default. Allowing indexing is a one-line change.

### High-Level Technical Design

Both surfaces read through the same aggregation. The public handler differs only in that it filters to active families and projects through an allowlist.

```mermaid
flowchart TB
  Admin[Dashboard: FamiliesAdmin] --> AdminAPI["/api/families, /api/families/metrics<br/>auth required"]
  Public[Public site: Families screen] --> PublicAPI["/api/public/families, /api/public/contribution-metrics<br/>no auth"]
  AdminAPI --> Summary[familySummary + familyPeriods]
  PublicAPI --> Allowlist[public field projection]
  Allowlist --> Summary
  AdminAPI --> Metrics[contribution-metrics module]
  PublicAPI --> Metrics
  Metrics --> Summary
  Summary --> Ctx[loadFamilySummaryContext]
  Ctx --> DB[(SQLite: families, contribution_payments, payment_allocations)]
```

Status is not new logic — it is the existing cascade in `calculatePeriodSummary` and `summarizePeriods`, which the filters and the breakdown both consume.

```mermaid
flowchart TB
  Start[Family periods for year] --> Any{Any period<br/>expected?}
  Any -->|no| NoPeriods[No periods: excluded from<br/>status counts for that year]
  Any -->|yes| Full{Outstanding<br/>is zero?}
  Full -->|yes| Paid[paid]
  Full -->|no| Late{Any period past<br/>its due date?}
  Late -->|yes| Overdue[overdue]
  Late -->|no| Some{Any amount<br/>paid?}
  Some -->|yes| Partial[partial]
  Some -->|no| Future{All periods<br/>still future?}
  Future -->|yes| NotDue[not_due]
  Future -->|no| Unpaid[unpaid]
```

The `no periods` branch is live today, not hypothetical: the 132 imported households carry `start_date` 2027-05-01, so a request for year 2026 returns an empty period list.

### Sequencing

U1, U2, and U4 are independent and can start in any order. U3 needs both the filter predicate U1 extracts and the metrics module U2 builds.

```mermaid
flowchart TB
  U1[U1. Admin filtering] --> U3[U3. Public endpoints]
  U1 --> U5[U5. Admin page]
  U2[U2. Metrics module + admin endpoint] --> U3
  U2 --> U5
  U4[U4. SVG charts] --> U5
  U4 --> U6[U6. Public screen + robots]
  U3 --> U6
```

---

## Implementation Units

### U1. Widen admin family filtering to status, tier, and house

**Goal:** The admin families endpoint accepts the full set of contribution statuses plus tier and house filters.

**Requirements:** R1, R2, R3. Mechanism per KTD6.

**Dependencies:** none.

**Files:**
- `server/index.js` — the `/api/families` handler
- `server/test/api.integration.test.js`

**Approach:**
1. Widen the accepted `status` values from `all|active|inactive|overdue` to also include `paid`, `partial`, `unpaid`, and `not_due`, matching the values `summarizePeriods` returns.
2. Keep `active` and `inactive` filtering on the family record's active flag — they are a different axis from contribution status and must not be folded together.
3. Add an `amount` filter matching `contribution_amount` exactly, and a `house` filter matching the stored `address` exactly.
4. Return the distinct tier amounts and house values alongside the family list so the UI can build its filter options without a second request or a hardcoded list. Compute these from the **unfiltered** roster, not the filtered result — deriving them after filtering collapses each dropdown to the option already selected and strands the user on it.
5. Extract the filter predicate into a function the public handler can call, rather than leaving it inline. U3 reuses it to satisfy R11, and a second copy would drift from this one.

**Patterns to follow:** the existing query-parameter validation and filter chain in the same handler; the `search` parameter's `cleanText` treatment.

`src/dashboard/FamiliesAdmin.tsx` is the only consumer of this parameter, so widening the accepted values cannot break another caller.

**Test scenarios:**
- Requesting `status=paid` against a year where one family is fully paid and one is not returns only the paid family.
- Requesting `status=partial` returns a family with a payment smaller than its expected amount, and excludes both fully-paid and zero-paid families.
- Requesting `status=not_due` returns families whose only period has a future due date.
- Requesting `status=overdue` returns families with a past-due unpaid period, and continues to behave as it does today.
- Requesting `status=inactive` returns deactivated families regardless of their payment state, proving the two axes stay independent.
- Requesting `amount=700` returns only ৳৭০০ households; `amount=1200` returns only ৳১২০০ households.
- Requesting a `house` value returns only households whose address matches it exactly.
- Combining `amount` and `status` applies both filters, not either.
- An unrecognized `status` value falls back to `all` rather than returning an error or an empty list.
- The response's distinct tier and house lists reflect the data actually stored, not a fixed set.
- Requesting `amount=700` still returns both tier options in the distinct list, proving the options come from the unfiltered roster.
- Requesting a year with no periods returns families without throwing.

**Verification:** the server suite passes, and a request for each status value returns a correctly partitioned list.

### U2. Extract the shared contribution-metrics module and expose it to admin

**Goal:** One pure module computes all five metric shapes; an authenticated endpoint serves them.

**Requirements:** R4, R5, R6, R7, R8, R9, R14. Mechanism per KTD2.

**Dependencies:** none.

**Files:**
- `server/contribution-metrics.js` (new)
- `server/index.js` — new `/api/families/metrics` route
- `server/test/contribution-metrics.test.js` (new)
- `server/test/api.integration.test.js`

**Approach:**
1. Write the module as pure functions over already-loaded family rows, their computed periods, and their payment rows — no database handle, so it unit-tests without a server.
2. Compute the five shapes named in R4 through R8. Group tier by `contribution_amount` and house by `address`.
3. Derive the monthly series in R8 from `contribution_payments.payment_date` within the requested year, excluding voided payments, accumulating forward across all twelve months so the line is monotonic.
4. Guard every percentage against a zero denominator, per R9.
5. Restrict the aggregation to active families, matching what `/api/overview` already counts. R14 requires the public and admin figures to agree, and U3 restricts the public surface to active families — if this one counted inactive households the two would diverge by construction.
6. Add the route, reusing `loadFamilySummaryContext` so the metrics request costs one pass over payments rather than one query per family.
7. Register `/api/families/metrics` **before** the existing `/api/families/:id` route. Express matches in registration order, so a later registration makes `:id` capture the literal `metrics`, and `findFamily` coerces it to `NaN` and returns 404 — the metrics route would never run.

**Execution note:** the percentage and empty-data edge cases are where this will actually break; write those unit tests before the aggregation body.

**Patterns to follow:** the expected/collected/outstanding/collectionRate computation already in the `/api/overview` handler — this module generalizes it, and the two must agree.

**Test scenarios:**
- With no payments recorded, collection progress returns zero collected, expected equal to the sum of active tiers, and a percent of zero rather than `NaN`.
- With no families at all, every metric returns empty structures rather than throwing.
- With one family fully paid and one unpaid, status breakdown counts exactly one paid and one unpaid.
- Tier breakdown over a mixed ৳১২০০ and ৳৭০০ roster reports each tier's expected total independently, and the two sum to the overall expected total.
- House breakdown groups by exact address, and a household whose address is unique forms its own group.
- The monthly series accumulates: a payment in March and another in June yields a June figure equal to the sum of both.
- A voided payment is excluded from the collected total, the status breakdown, and the monthly series.
- A year with no periods (families starting in a later year) reports zero expected and does not divide by zero.
- Percent collected rounds consistently with the existing overview computation for the same inputs.
- An inactive family contributes nothing to expected, collected, or the status counts.
- The metrics endpoint rejects an unauthenticated request.
- The metrics endpoint rejects an invalid year the same way the families endpoint does.
- `GET /api/families/metrics` returns metrics rather than a 404, proving it is not being swallowed by the `:id` route.

**Verification:** the module's unit tests pass without a database; the endpoint returns all five shapes for a seeded year; the overview endpoint's numbers are unchanged.

### U3. Public read endpoints with an explicit field allowlist

**Goal:** Anonymous visitors can read the active family roster, one household's payments, and the metrics.

**Requirements:** R10, R11, R12, R13, R14. Mechanism per KTD1; governed by KD1 and KD2.

**Dependencies:** U1 (for the extracted filter predicate), U2 (for the metrics module).

**Files:**
- `server/index.js` — three new routes under `/api/public/`
- `server/test/api.integration.test.js`
- `server/test/http-security.integration.test.js`

**Approach:**
1. Add `GET /api/public/families`, `GET /api/public/families/:id`, and `GET /api/public/contribution-metrics`, each without `currentAuth`. GET is already exempt from the Origin and CSRF boundary via `SAFE_METHODS`, so no middleware change is needed.
2. Build every response through a projection function that names each published field explicitly. Publish code, name, head name, phone, house, tier amount, expected, paid, outstanding, and status. Per R13, do not publish family notes, `received_by`, void fields, `request_key`, or `ledger_transaction_id`.
3. Restrict the list and the metrics to active families, per the scope boundary.
4. Serve the detail route's payments from `contribution_payments`, projecting date, amount, method, and reference only.
5. Accept the same status, tier, house, and search filters as U1 by calling the predicate U1 extracted, per R11 — do not write a second copy.
6. Return 404 from the detail route for an inactive or unknown family, so inactive households are not readable by direct id.
7. Register these under `/api/public/` rather than as sub-paths of `/api/families`, so the literal-versus-`:id` ordering hazard U2 hits does not apply here.

**Execution note:** start with a failing test asserting the excluded fields are absent from each response. That assertion is the unit's real contract and should exist before the projection does.

**Patterns to follow:** the unauthenticated `/api/transactions` handler, which already demonstrates a public read filtered to publishable rows.

**Test scenarios:**
- An unauthenticated request to the public list returns 200 with the active families.
- The public list omits inactive families that the admin list returns.
- No object in any public response carries a notes, received-by, void-reason, request-key, or ledger-transaction-id field.
- Phone number is present in the public payload, per KD2.
- The public detail route returns the household's non-voided payments with date, amount, method, and reference.
- A voided payment does not appear in the public detail response.
- The public detail route returns 404 for an inactive family and for an unknown id.
- Public and admin metrics for the same year report identical expected, collected, and outstanding totals, including when an inactive family exists in the roster.
- Public filters partition the list the same way the admin filters do for the equivalent query.
- An invalid year returns 400 rather than a stack trace.
- A POST to a public families path is rejected, confirming the read-only surface.

**Verification:** the server suite passes; an unauthenticated request returns the roster; a field-absence assertion covers every public response shape.

### U4. SVG chart primitives

**Goal:** Four reusable presentational chart components rendering against the existing palette.

**Requirements:** R4, R5, R6, R7, R8, R9. Mechanism per KTD3.

**Dependencies:** none.

**Files:**
- `src/components/charts/ProgressBar.tsx` (new)
- `src/components/charts/Donut.tsx` (new)
- `src/components/charts/GroupedBars.tsx` (new)
- `src/components/charts/LineChart.tsx` (new)

**Approach:**
1. Keep every component pure and presentational — data in as props, SVG out, no fetching and no formatting decisions beyond layout.
2. Draw with a `viewBox` and no fixed pixel width so charts scale inside the existing responsive grid.
3. Take colours from `src/theme.ts` rather than literal hex values, so the charts stay consistent if the palette changes.
4. Render an explicit empty state when a series is empty or all values are zero, per R9 — an empty chart frame with a caption, never a collapsed or absent element.
5. Label values in Bengali numerals via the existing `toBn` and `formatTk` helpers so charts match the rest of the interface.

**Patterns to follow:** the inline-style, palette-token approach used throughout `src/dashboard/accountingUi.tsx` and `src/dashboard/ui.ts`.

**Test scenarios:** no automated runner exists for frontend code; these are browser-verified.
- A progress bar at zero collected renders a visible empty track with a ০% label, not a zero-width element.
- A progress bar at full collection renders a filled track capped at 100% and does not overflow its container.
- A donut with all counts zero renders its empty state rather than an invisible circle.
- A donut with a single non-zero category renders that category as the full ring.
- Grouped bars with two tiers render both groups with a shared vertical scale, so bar heights are comparable across groups.
- Grouped bars with one group whose value is far larger than the other keep the smaller bar visible rather than rounding it to nothing.
- A line chart with a single data point renders a visible marker rather than an invisible zero-length line.
- A line chart with an all-zero series renders a flat baseline and its empty-state caption.
- Every chart scales without horizontal overflow at a 360px viewport width.
- Numeric labels render in Bengali numerals.

**Verification:** each chart renders correctly at mobile and desktop widths, with the empty case exercised by loading a year that has no payments.

### U5. Admin families page — filter bar and metrics panel

**Goal:** The committee can filter the roster by status, tier, and house, and see the five metrics above it.

**Requirements:** R1, R2, R3, R4, R5, R6, R7, R8, R9.

**Dependencies:** U1, U2, U4.

**Files:**
- `src/dashboard/FamiliesAdmin.tsx`
- `src/api.ts`

**Approach:**
1. Extend the existing filter row with tier and house selects, and widen the status select to the five contribution statuses while keeping the existing active/inactive options.
2. Populate the tier and house options from the distinct values U1 returns, so a new tier appears without a code change.
3. Add the metrics client method and render a metrics panel above the filter bar using the U4 components.
4. Keep the year selector as the single time control for both the metrics and the list, so the two can never display different years.
5. Leave CSV import and export, family creation, and the detail view untouched.

**Patterns to follow:** the existing filter grid and `inputStyle` selects in the same file; the `card` wrapper from `src/dashboard/ui.ts` for the metrics panel. `StatusChip` in `src/dashboard/accountingUi.tsx` already defines the Bengali label and colour for all five statuses — source the filter option labels from it rather than writing new strings, so the dropdown and the row chips cannot disagree.

**Test scenarios:** browser-verified.
- Selecting পরিশোধিত narrows the list to fully-paid households and updates the visible count.
- Selecting ৳৭০০ narrows the list to that tier, and the metrics panel continues to describe the whole roster rather than the filtered subset.
- Selecting a house narrows the list to that para.
- Combining a tier and a status applies both.
- Changing the year updates the metrics and the list together, with no interval where they disagree.
- Selecting year ২০২৬, which has no periods, renders zeroed metrics and an intact list rather than an error.
- Clearing all filters restores the full 132-household list.
- The existing search box continues to match on code, name, and phone.
- CSV export still produces the same columns it does today.

**Verification:** every filter combination returns a correctly narrowed list, and the metrics panel matches the values the metrics endpoint returns for the same year.

### U6. Public family contribution screen and robots exclusion

**Goal:** A public tab shows the roster, filters, metrics, and per-household payment history.

**Requirements:** R10, R11, R12, R15. Mechanism per KTD4 and KTD5; governed by KD1 and KD2.

**Dependencies:** U3, U4.

**Files:**
- `src/types.ts` — extend the `Screen` union
- `src/components/BottomNav.tsx` — add the tab
- `src/components/MenuOverlay.tsx` — add the menu entry
- `src/screens/Families.tsx` (new)
- `src/PublicSite.tsx` — route the new screen
- `src/api.ts` — public client methods
- `src/i18n.ts` — the nav label and screen strings
- `public/robots.txt` (new)

**Approach:**
1. Extend the `Screen` union and add the tab to both navigation surfaces, following the shape the four existing screens already use.
2. Build the screen in the order named in R10 and R11: year selector, metrics, filters, list — so a visitor sees the summary before the roster.
3. Reuse the U4 chart components rather than writing public-specific variants.
4. Render household detail as an in-screen view with a back control, mirroring how the admin page swaps between list and detail, rather than adding a router route.
5. Add `robots.txt` disallowing the public family path, per KTD5.
6. Keep all Bengali strings in `src/i18n.ts` alongside the existing `T` entries rather than inlining them in the screen.

**Patterns to follow:** `src/screens/Accounts.tsx` for the screen shell, loading state, and error handling; the list-versus-detail swap in `src/dashboard/FamiliesAdmin.tsx`. Reuse `StatusChip` from `src/dashboard/accountingUi.tsx` so the public page uses the same status wording and colours as the dashboard.

**Test scenarios:** browser-verified.
- Opening the site in a logged-out browser shows the new tab and loads the roster without a login prompt.
- The list shows name, phone, house, tier, and status for each household.
- A household with no phone number renders an empty phone cell, not the string `undefined`.
- Filtering by status, tier, and house narrows the public list the same way the admin filters do.
- Selecting a household opens its payment history; the back control returns to the list with filters still applied.
- A household with no payments shows an explicit empty state rather than a blank panel.
- The five metrics render on first load with no filters applied.
- The page renders without horizontal overflow at a 360px viewport.
- With the API stopped, the screen shows its error state rather than a blank page or an unhandled rejection.
- `robots.txt` is served from the built output and disallows the family path.
- The four existing tabs continue to work and the bottom bar stays legible with five items at 360px.

**Verification:** the roster, filters, metrics, and detail view all work in a logged-out browser session, and the public figures match the dashboard for the same year.

---

## Verification Contract

| Gate | Command | Applies to |
|---|---|---|
| Server tests | `npm test --prefix server` | U1, U2, U3 |
| Typecheck and build | `npm run build` | U4, U5, U6 |
| Infrastructure tests | `npm run test:infra` | regression check before landing |
| Browser verification | dev server via `.claude/launch.json`, logged out and logged in | U4, U5, U6 |

The frontend has no test runner. `npm run build` runs `tsc -b` and is the only automated gate on U4 through U6; their behavioral coverage is the browser scenarios each unit names. Do not report those units as verified on a passing build alone.

**Baseline as of 2026-08-03, measured on Windows.** The server suite has two pre-existing failures unrelated to this work, both environmental:

- `test/litestream-config.test.js` — a regex expecting `\n` line endings fails against the CRLF checkout.
- `test/restore.integration.test.js` — `EPERM` creating a symlink; Windows needs Developer Mode or elevation.

The three files this plan extends are green: `api.integration`, `accounting`, and `http-security` pass 21/21. Treat those two failures as the starting baseline rather than a regression, and do not attempt to fix them here.

Two invariants to re-check before landing:

- `/api/overview` returns the same numbers it does today. U2 generalizes its computation and must not alter it.
- No public response carries an excluded field. This is the security property of the whole change and deserves an explicit assertion rather than a visual check.

---

## Definition of Done

**Global**

- All five contribution statuses, and every tier and house present in the data, are filterable on the admin page.
- The five metrics render on both surfaces and report identical figures for the same year.
- An anonymous visitor can read the roster, filter it, see the metrics, and open a household's payment history.
- No public response contains family notes, the receiving staff member, void reasons, request keys, or ledger transaction ids.
- `robots.txt` is present in the built output.
- The build passes, and the server suite shows no failures beyond the two environmental ones the Verification Contract records as baseline.
- Code from approaches that did not work out is removed, not left in the diff.

**Per unit**

| Unit | Done when |
|---|---|
| U1 | Each status, tier, and house filter partitions the list correctly, and active/inactive stays independent of payment status |
| U2 | The metrics module's unit tests pass without a database, and `/api/overview` is unchanged |
| U3 | Unauthenticated reads work, the field-absence assertion passes for every public shape, and public metrics match admin metrics with an inactive family present |
| U4 | All four charts render at mobile and desktop widths, including their empty states |
| U5 | Filters and metrics update together with the year selector, and existing page functions are unaffected |
| U6 | The public tab works in a logged-out browser and its figures match the dashboard |

---

## Risks & Dependencies

- **No frontend test runner.** Half this change is frontend, and `tsc -b` is the only automated gate on it. The browser scenarios in U4 through U6 are the real coverage, and they are manual. This is the largest quality risk in the plan.
- **The feature launches empty.** Zero payments are recorded and zero phone numbers are stored, so every metric reads zero and every phone cell is blank until collection starts and the backfill happens. R9 exists because of this; the empty states are the first thing anyone will see, not an edge case.
- **House grouping depends on exact address strings.** The four values were normalized during import, but nothing enforces them. A future typo silently creates a fifth group in the house breakdown. Structuring the field is deferred.
- **Publishing is irreversible in practice.** Once names, phone numbers, and non-payment status are public, copies exist outside the site's control. `robots.txt` limits discovery, not access.
- **Metrics cost grows with the roster.** The aggregation loads every active family and their periods per request, on an unauthenticated endpoint. At 132 households this is negligible; it is worth revisiting alongside the deferred rate limiting if the roster grows substantially.

---

## Sources & Research

- `server/accounting.js` — `calculatePeriodSummary` and `summarizePeriods` produce the five status values the filters and breakdown consume, and `generateContributionPeriods` explains why year 2026 returns no periods for the current roster.
- `server/index.js`, `/api/families` handler — the current status allowlist that U1 widens.
- `server/index.js`, `/api/overview` handler — the existing expected/collected/outstanding/collectionRate computation that U2 generalizes.
- `server/index.js`, `loadFamilySummaryContext` — the batched payment, member, and last-payment loader that keeps metrics to one pass.
- `server/auth.js` — `SAFE_METHODS` exempts GET from the Origin and CSRF boundary, which is why public read endpoints need no middleware change.
- `server/index.js`, payment recording — family contributions are written to the ledger as `visibility: 'private'`, the prior decision this plan's public surface deliberately works around rather than reverses.
- `src/screens/Accounts.tsx` — the public screen shell, loading, and error patterns U6 follows.
- `src/dashboard/FamiliesAdmin.tsx` — the filter grid and list/detail swap that U5 extends and U6 mirrors; also the only caller of the `status` query parameter U1 widens.
- `src/dashboard/accountingUi.tsx`, `StatusChip` — Bengali labels and colours for all five contribution statuses already exist here, which settles the terminology for both the filters and the public page.
- `server/test/api.integration.test.js` — the `withServer` in-memory harness that U1, U2, and U3 extend.
