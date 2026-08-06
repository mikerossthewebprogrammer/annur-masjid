---
title: Mobile-Operable Admin Dashboard - Plan
type: feat
date: 2026-08-05
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
execution: code
product_contract_source: ce-plan-bootstrap
---

# Mobile-Operable Admin Dashboard

## Goal Capsule

Make every task behind `/dashboard` completable on a phone. Done when an admin can log in, read the monthly overview, record an income or expense, filter the ledger, find a household, record a contribution payment against selected months, produce its receipt, add a member, upload a billing document, edit prayer times, reset a user's password, and read the audit history — all on a 360px-wide screen, with no sideways page scrolling, no pinch-zoom to read or tap, and no step that only works on a desktop browser.

**Authority hierarchy.** Product behavior follows the Requirements (R-IDs). Implementation mechanism follows the Key Technical Decisions (KTD-IDs) within their cited R constraints. Where a unit's Approach appears to disagree with either, the R or KTD wins.

**Execution profile.** This repo has no frontend test runner and this plan does not add one. `npm run build` (`tsc -b` + Vite) is the only automated gate; the real coverage is the browser verification scenarios each unit names, run against the dev server at the widths listed in the Verification Contract. Do not report a unit verified on a passing build alone. Server and infra suites are regression checks only — this plan changes no server code.

**Stop conditions.** Stop and surface a blocker if: making a screen reflow requires changing what data it fetches or what a role is permitted to do; the audit table's restack cannot keep assistive-technology table semantics at desktop width without duplicating the row markup; or the receipt rework would change the receipt's content rather than only how it is rendered and printed.

**Tail ownership.** Implementation and local browser verification only. Deploying to production and verifying on physical devices are separate work.

---

## Product Contract

### Summary

Make the admin dashboard fully operable from a phone — all eleven screens behind `/dashboard` plus login and the auth dialogs — so committee work no longer requires a computer. The work is presentation and interaction only: layout reflow, input ergonomics, and replacing the three interactions that assume a desktop browser.

### Problem Frame

The dashboard was built desktop-first inside a 1100px content column, and almost all of its styling lives in React inline `style={{}}` objects. Inline styles cannot express media queries, so the responsive vocabulary that exists — `.admin-stat-grid`, `.admin-two-col`, `.admin-scroll`, `.admin-hide-mobile` in `src/styles.css` — reaches only the handful of containers that opted into it. Everything else reflows by accident: `flexWrap: 'wrap'` on rows with fixed-width cells produces ragged multi-line stacks, and the rows that lack `flexWrap` overflow instead.

The consequences are concrete rather than cosmetic. Every text input in the dashboard computes below 16px, which makes iOS Safari zoom the viewport on focus, so filling a form means the layout jumps and the user pinches back out between fields. The row action buttons (`compactButton`, `rowBtn`) are roughly 28-30px tall, below every published touch-target minimum. The billing-document inline editor uses a fixed two-column grid whose minimum width exceeds a 360px viewport. The prayer-times editor lays out three 90px fixed columns plus a 140px minimum in one flex row. The audit history is a table with `minWidth: 720` inside a horizontal scroller. The payment receipt opens a written-into popup whose HTML carries no viewport meta tag, so it renders at desktop width on a phone. Password reset and payment voiding collect required text through native `prompt()`.

The public site does not have this problem — it was built mobile-first with a bottom tab bar below 860px, and the README records that convention. The dashboard simply never received the same treatment.

### Key Decisions

- **Responsive vocabulary extends the existing `src/styles.css` layer.** No CSS framework, no CSS-in-JS, no build change. Governs R1, R2, R7, R11. (session-settled: user-directed — chosen over introducing Tailwind or CSS modules: the repo's stated convention is pure CSS `@media` in `src/styles.css`, and a second styling system would leave two mechanisms side by side.)
- **Scope reaches past layout into the interactions that are broken on mobile.** Input zoom, touch-target size, receipt printing, and native `prompt()` flows are in scope, not just reflow. Governs R4, R5, R9, R10. (session-settled: user-directed — chosen over a layout-only pass: the goal is task completion from a phone, and a screen that reflows correctly but cannot produce a receipt still sends the user back to a computer.)
- **Dense rows restack rather than scroll sideways.** Governs R7, R8. (session-settled: user-approved — chosen over keeping horizontal scroll: scroll hides data behind a gesture, and the goal is completing work, not inspecting it.)
- **Verification is visual at real viewport widths.** Governs R12. (session-settled: user-approved — chosen over adding a frontend test runner: the repo has none, the prior plan established the same profile, and adding one is a separate decision.)

### Actors

- A1. **Admin** — sees all seven tabs, and is the only role that can reach documents, users, audit, backup download, CSV import, payment voiding, and the finance settings.
- A2. **Editor** — sees four tabs (overview, transactions, families, prayer) and cannot manage families or void payments.

Role gating already works and is not part of this change. It matters here only because the tab strip renders four items for A2 and seven for A1, so the navigation treatment must read correctly at both counts.

### Requirements

**Task completion on a phone**

- R1. Every task listed in the Goal Capsule can be completed at a 360px viewport width without horizontal page scrolling.
- R2. No dashboard screen produces page-level horizontal overflow between 320px and 430px.
- R3. Section navigation stays reachable from anywhere on a long page without scrolling back to the top.
- R4. Focusing any text-entry control does not cause iOS Safari to zoom the viewport.
- R5. Every interactive control presents at least a 44x44 CSS px touch target at mobile widths.
- R6. No content or control sits under the notch or home indicator on a device with display cutouts.

**Data legibility**

- R7. Multi-column list rows present as labeled stacked cards at mobile widths, with every field the desktop row shows still visible.
- R8. The audit history reads without horizontal scrolling on a phone, and keeps table semantics for assistive technology at desktop width.

**Interactions that currently assume a desktop browser**

- R9. A contribution receipt can be produced from a phone without leaving the dashboard, and renders at phone width rather than desktop width.
- R10. Every required text input is a visible, labeled, in-page control — no native `prompt()` anywhere in the dashboard.

**Preservation**

- R11. Layout and information density at 860px and above are unchanged.
- R12. No behavior, data, permission, validation, or API contract changes. This is presentation and interaction only.

### Acceptance Examples

- AE1. **Recording a payment on a phone.** Covers R1, R5, R7.
  - **Given** an admin on a 360px screen viewing a household with four unpaid months
  - **When** they open the payment form, tick two months, enter an allocation for each, and save
  - **Then** every checkbox and amount field is tappable without zooming, the running total is visible with the save button, and the payment is recorded.
- AE2. **Filling a form without the page jumping.** Covers R4.
  - **Given** an admin on iOS Safari opening the new-family form
  - **When** they tap the household name field
  - **Then** the viewport does not zoom and the rest of the form stays where it was.
- AE3. **Reading the audit history.** Covers R8.
  - **Given** an admin on a 360px screen opening the audit tab
  - **When** they scroll the list
  - **Then** each entry shows its time, user, action, subject, and detail stacked and labeled, with no sideways scrolling — and the same screen at 1280px still renders a column-aligned table.
- AE4. **Producing a receipt.** Covers R9.
  - **Given** an admin on a phone viewing a recorded payment
  - **When** they tap the receipt action
  - **Then** the receipt renders legibly at phone width and reaches the OS print/share sheet without the dashboard being replaced by a separate tab.
- AE5. **Editor with four tabs.** Covers R3.
  - **Given** an editor on a 360px screen scrolled to the bottom of the transaction list
  - **When** they want the families tab
  - **Then** navigation is reachable without scrolling back to the top.

### Scope Boundaries

- The public site's own screens and chrome (`src/PublicSite.tsx`, `src/screens/`, `src/components/Header.tsx`, `src/components/MenuOverlay.tsx`, `src/components/BottomNav.tsx`) are already responsive and are not edited. Three shared components do reach the public site and will change as a consequence of dashboard work — see System-Wide Impact. Those changes are in scope to verify, not to avoid.
- No server, API, schema, session, or permission change.
- No visual redesign, re-theming, dark mode, or copy change beyond what reflow requires.
- No new runtime dependency, CSS framework, or build-tool change.

#### Deferred to Follow-Up Work

- Offline write support or queued mutations for poor-connectivity use.
- A frontend test runner and component-level regression tests for the responsive layer.
- Physical-device verification across a device matrix.
- Reworking `alert()` and `confirm()` calls. `prompt()` is in scope because it collects required text with no visible label; the confirmation dialogs are legible and functional on mobile and are left alone.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **The responsive layer is a set of `.admin-*` utility classes in `src/styles.css`, written mobile-first.** Base (unprefixed) rules describe the phone layout; `min-width` queries add tablet and desktop. This extends the block already at `src/styles.css:633-674` rather than introducing a framework, matching the convention the README states for the public site. Governs R1, R2, R7, R11.
- KTD2. **Breakpoints reuse the existing 520 / 700 / 860 values.** 860px is already the site-wide desktop boundary (`.mobile-only` / `.desktop-only`), 700px is already the admin grid boundary, and 520px is already the small-phone boundary. Introducing a fourth scale would make the dashboard reflow at different points than the public site. Governs R11.
- KTD3. **Responsive-relevant properties move out of the inline style objects and into classes; `!important` is reserved for local overrides that must lose at mobile width.** An inline `style` attribute outranks any class rule, so a property that needs to change by breakpoint cannot stay inline. Font size, min-height, padding, and grid/flex direction move from `inputStyle`, `compactButton`, `dangerButton`, `primaryBtn`, and `subtleBtn` into `.admin-input` / `.admin-btn` classes. Call sites that spread an override (`{...inputStyle, minHeight: 34}`) keep working and keep winning — which is correct on desktop and wrong on mobile, so those specific sites are handled explicitly in their units. The existing rules at `src/styles.css:670-673` already use `!important` for exactly this reason; the pattern is local precedent, not a new hack. Governs R4, R5.
- KTD4. **Dense multi-column rows restack into labeled cards below 700px via a shared `.admin-card-row` class, not horizontal scroll.** Each cell carries its label so a stacked field is still identifiable. Applies to the family, transaction, user, document, member, and payment rows. Governs R7.
- KTD5. **The audit table keeps its `<table>` element and restacks with CSS, with explicit ARIA roles added so semantics survive `display: block`.** Setting `display: block` on table elements strips their implicit table roles, so `role="table"`, `role="rowgroup"`, `role="row"`, `role="columnheader"`, and `role="cell"` are declared on the markup and the mobile cells render their header text from a `data-label` attribute. This keeps one DOM and one render path rather than shipping a table and a card list and hiding one. Governs R8.
- KTD6. **Navigation becomes a sticky tab strip with a scroll affordance and active-tab-into-view, not a bottom tab bar.** The strip must carry seven destinations for an admin, which exceeds what a bottom bar holds legibly, and the public site's `BottomNav` pattern tops out at five. Making the existing strip sticky solves the actual complaint — losing navigation at the bottom of a long list — without a second navigation model. Governs R3.
- KTD7. **Receipt printing moves in-page: a print-only section rendered in the dashboard document plus `window.print()`, replacing the written-into popup.** The popup's HTML has no viewport meta tag, so a phone lays it out at the ~980px default and renders it zoomed out; mobile browsers also ignore the `width`/`height` window features and open a full tab, replacing the dashboard. Rendering into the existing document inherits the app's viewport and keeps the user in place. Print scoping uses an `@media print` block. Governs R9.
- KTD8. **`prompt()` flows become in-page forms reusing the existing modal pattern.** `ChangePassword` and `StepUpDialog` already establish the overlay-plus-card shape in this codebase. A native prompt renders its message as unstyled dialog text with an unlabeled input, truncates on narrow screens, and cannot carry the Bangla field labelling the rest of the dashboard uses. Governs R10.
- KTD9. **Text-entry controls compute at 16px minimum below 700px.** iOS Safari zooms the viewport when a focused input's computed font size is under 16px. `.filter-input` and `.filter-select` are currently 14px and `inputStyle` is 13px, so every form in the dashboard triggers it. Desktop keeps the denser size above the breakpoint. Governs R4.
- KTD10. **Interactive controls get a 44x44 CSS px minimum at mobile widths.** WCAG 2.2 SC 2.5.5 (AAA) specifies 44x44 and SC 2.5.8 (AA) specifies 24x24; Apple's guidance is 44pt and Material's is 48dp. Taking 44 satisfies all three. The floor applies below 700px only, so desktop density is preserved per R11. Governs R5.

### Assumptions

- 360px is the narrowest width worth designing to. It covers the common Android floor; 320px (iPhone SE) is checked for overflow but not optimized for density.
- The dashboard is used in portrait. Landscape is expected to work as a consequence of the same fluid layout, not designed for separately.
- The PWA already scopes `/` with a navigation fallback, so `/dashboard` is installable today and needs no manifest change.
- Bengali text and Bengali numerals render at the same metrics as the Latin equivalents for width budgeting. The Bangla face (SolaimanLipi) is self-hosted, so layout does not depend on a webfont race.

### High-Level Technical Design

The responsive vocabulary is defined once in `src/styles.css` and consumed by every screen. U1 establishes the vocabulary; every later unit applies it. No screen invents its own breakpoint.

```mermaid
flowchart TB
  A["src/styles.css<br/>.admin-* responsive layer<br/>breakpoints 520 / 700 / 860"] --> B["src/dashboard/ui.ts<br/>card, buttons, fieldLabel"]
  A --> C["src/dashboard/accountingUi.tsx<br/>inputStyle, chips, SectionHeading"]
  B --> D["Dashboard shell<br/>sticky header + tab strip"]
  C --> D
  B --> E["Screens<br/>overview, transactions, families,<br/>documents, prayer, users, audit"]
  C --> E
  B --> F["Auth surfaces<br/>login, MFA, modals"]
  C --> F
  A --> G["Print layer<br/>@media print receipt section"]
```

Breakpoint behaviour by content shape. Every screen picks from this table rather than choosing per-component:

| Content shape | Below 700px | 700-859px | 860px and up |
|---|---|---|---|
| KPI / stat grid | 2 columns | 4 columns | 4 columns |
| Form field grid | 1 column | 2 columns | auto-fit |
| Multi-column list row | stacked labeled card | condensed row | full row |
| Audit table | stacked labeled card | horizontal scroll | full table |
| Page action group | full-width stacked buttons | inline wrap | inline |
| Text-entry control | 16px, 44px min height | 14px | 14px |
| Row action button | 44px min target | 32px | 32px |
| Tab strip | sticky, scrollable, snap | sticky, scrollable | static, full |

The row restack is the central visual change. A desktop row lays its cells out horizontally with the label implied by column position; a mobile card stacks them and renders each label explicitly:

```mermaid
flowchart TB
  subgraph Desktop["At 860px and up - one row"]
    direction LR
    D1["Name<br/>+ meta line"] --- D2["Amount"] --- D3["Outstanding"] --- D4["Status chip"] --- D5["Chevron"]
  end
  subgraph Mobile["Below 700px - stacked card"]
    direction TB
    M1["Name + meta line"] --> M2["Status chip"]
    M2 --> M3["Amount: label + value"]
    M3 --> M4["Outstanding: label + value"]
  end
  Desktop -.->|"same DOM, CSS reflow"| Mobile
```

### Sequencing

U1 defines the vocabulary and unblocks everything else. U2 makes the shell usable so later units can be verified by navigating on a phone rather than by editing the URL. U3 through U9 apply the vocabulary screen by screen and are independent of one another. U10 replaces the interactions that no amount of layout work fixes. U11 proves the Goal Capsule end to end.

```mermaid
flowchart TB
  U1["U1 Mobile foundation"] --> U2["U2 Shell and navigation"]
  U1 --> U3["U3 Login and auth dialogs"]
  U2 --> U4["U4 Overview"]
  U2 --> U5["U5 Transactions and filters"]
  U2 --> U6["U6 Families list"]
  U6 --> U7["U7 Family detail and payments"]
  U2 --> U8["U8 Documents and prayer times"]
  U2 --> U9["U9 Users and audit"]
  U7 --> U10["U10 Receipt and prompt replacement"]
  U9 --> U10
  U3 --> U11["U11 Mobile task sweep"]
  U4 --> U11
  U5 --> U11
  U8 --> U11
  U10 --> U11
```

---

## System-Wide Impact

Three components are rendered by both the dashboard and the public site. Editing them for the dashboard changes the public site whether or not that is intended, so each is named here with its blast radius and the unit that owns verifying it.

| Shared surface | Public consumer | Changed by | Consequence |
|---|---|---|---|
| `.filter-input` / `.filter-select` CSS classes | the public Accounts screen, via `TxnFilters` | U1 (16px floor, 44px min-height) | The public filter panel's controls grow on mobile. These classes exist nowhere else, so `TxnFilters` is their only render path |
| `src/components/TxnFilters.tsx` | `src/screens/Accounts.tsx:101` | U5 (chip sizing, stacked date range) | Every filter-panel layout change lands on the public ledger screen too |
| `src/components/ContributionMetricsPanel.tsx` | `src/screens/Families.tsx:146` | U6 (chart block reflow) | The five contribution charts are the same component on both surfaces |

`src/dashboard/accountingUi.tsx` is also reached from the public side — `ContributionMetricsPanel` and `src/screens/Families.tsx:12` import `CONTRIBUTION_STATUSES` and `STATUS_META` from it. Those two exports are data rather than style and U1 does not touch them, but the file is not dashboard-private and edits to it need that in mind.

The direction of the change is favourable: the public Accounts screen has the same sub-16px inputs and the same iOS focus-zoom problem, so U1 improves it. The risk is not the change itself but discovering it in production instead of planning for it. Every unit that touches a shared surface carries a public-site verification scenario, and R11's desktop-unchanged rule extends to the public site's desktop layout.

---

## Alternative Approaches Considered

- **A bottom tab bar for dashboard navigation**, mirroring `src/components/BottomNav.tsx`. Rejected in KTD6: an admin has seven destinations and the public bar carries five, so it would need a "more" sheet — a second navigation model and a two-tap path to the tabs an admin uses least often. A sticky strip solves the actual complaint (losing navigation at the bottom of a long list) with one model. Worth revisiting if the tab count drops or usage data shows four tabs dominating.
- **A CSS framework (Tailwind) or CSS modules** instead of extending `src/styles.css`. Rejected in KTD1: the repo's stated convention is pure CSS `@media` in one stylesheet, the public site already follows it, and adopting a framework means a build change plus two styling systems coexisting for as long as the inline styles remain.
- **A `useMediaQuery` hook driving different component trees per breakpoint.** Rejected in favour of CSS reflow: it would put layout decisions in React state, add resize listeners to eleven screens, and give the audit view two render paths to keep in sync. CSS handles every case in this plan, and KTD5 shows the one place where semantics need explicit help.
- **Rendering the audit view as a card list on mobile and a table on desktop, hiding one with CSS.** Rejected in KTD5: it duplicates the row markup and doubles the surface where a column can drift out of sync. Restacking one DOM with explicit ARIA roles keeps a single render path.

---

## Implementation Units

### Unit Index

| U-ID | Title | Key files | Depends on |
|---|---|---|---|
| U1 | Mobile foundation and shared primitives | `src/styles.css`, `src/dashboard/ui.ts`, `src/dashboard/accountingUi.tsx` | — |
| U2 | Dashboard shell and sticky navigation | `src/dashboard/Dashboard.tsx`, `src/styles.css` | U1 |
| U3 | Login and auth dialogs | `src/dashboard/Login.tsx`, `src/auth/`, `src/dashboard/ChangePassword.tsx` | U1 |
| U4 | Overview | `src/dashboard/OverviewAdmin.tsx` | U2 |
| U5 | Transactions and filters | `src/dashboard/TransactionsAdmin.tsx`, `src/components/TxnFilters.tsx` | U2 |
| U6 | Families list and filter bar | `src/dashboard/FamiliesAdmin.tsx`, `src/components/ContributionMetricsPanel.tsx` | U2 |
| U7 | Family detail, members, and payment recording | `src/dashboard/FamiliesAdmin.tsx` | U6 |
| U8 | Billing documents and prayer times | `src/dashboard/BillingDocumentsAdmin.tsx`, `src/dashboard/PrayerTimesAdmin.tsx` | U2 |
| U9 | Users and audit history | `src/dashboard/UsersAdmin.tsx`, `src/dashboard/AuditAdmin.tsx`, `src/styles.css` | U2 |
| U10 | Receipt printing and prompt replacement | `src/dashboard/FamiliesAdmin.tsx`, `src/dashboard/UsersAdmin.tsx`, `src/styles.css` | U7, U9 |
| U11 | End-to-end mobile task sweep | verification only | U3, U4, U5, U8, U10 |

### U1. Mobile foundation and shared primitives

**Goal:** Define the `.admin-*` responsive vocabulary every other unit consumes, and fix the two ergonomic defects that affect every screen at once — input font size and touch-target height.

**Requirements:** R4, R5, R6, R11. Implements KTD1, KTD2, KTD3, KTD9, KTD10.

**Dependencies:** none.

**Files:**
- `src/styles.css` — extend the block at lines 633-674 into the full admin responsive layer
- `src/dashboard/ui.ts` — `card`, `fieldLabel`, `primaryBtn`, `subtleBtn`
- `src/dashboard/accountingUi.tsx` — `inputStyle`, `compactButton`, `dangerButton`, `StatusChip`, `SectionHeading`

**Approach:**

1. Raise `.filter-input` and `.filter-select` to `font-size: 16px` at base and add a `@media (min-width: 700px)` rule returning them to 14px. Give both a `min-height: 44px` at base, 40px above the breakpoint. These two classes render only inside `src/components/TxnFilters.tsx`, which the public Accounts screen also uses — see System-Wide Impact. The change is wanted there too, but verify it rather than assume it.
2. Add `.admin-input` carrying the same font-size and min-height rules, and strip `fontSize`, `minHeight`, and `padding` out of `inputStyle` in `accountingUi.tsx` so the class governs them. Leave the colour, border, radius, and font-family properties inline — they do not vary by width.
3. Add `.admin-btn`, `.admin-btn--compact`, and `.admin-btn--danger` with a 44px minimum target below 700px and the current 28-32px density above it. Strip the corresponding properties out of `compactButton` and `dangerButton`, and out of `primaryBtn` / `subtleBtn` in `ui.ts`.
4. Add the shared layout classes the later units apply: `.admin-card-row` (the row-to-card restack from KTD4), `.admin-form-grid` (1 column below 700px, 2 above, auto-fit above 860px), `.admin-action-group` (full-width stacked buttons below 700px, inline above), and `.admin-page-head`.
5. Add safe-area padding helpers using `env(safe-area-inset-*)`, mirroring the existing usage in `src/components/BottomNav.tsx:24`. `viewport-fit=cover` is already set in `index.html`, so without these, content can sit under the home indicator.
6. Apply `.admin-input` and `.admin-btn` at the call sites in the two primitive modules only. Screen-level call sites are converted in their own units so each screen's diff stays reviewable.

**Patterns to follow:** the existing `.admin-stat-grid` / `.admin-two-col` block at `src/styles.css:641-668` — same naming, same mobile-first shape with `min-width` queries. The public site's 860px block at `src/styles.css:568-610` for how desktop overrides are grouped.

**Execution note:** this unit changes shared primitives used by roughly 25 call sites across the dashboard, so run `npm run build` before moving on. A screen that renders unchanged after this unit is the expected outcome — visible reflow arrives with its own unit.

**Test scenarios:**
- Tapping a text input on an iOS Safari viewport does not zoom the page, on both `.filter-input` fields and `inputStyle` fields.
- Every button in `ui.ts` and `accountingUi.tsx` measures at least 44px tall at a 360px viewport and returns to its current height at 1280px.
- The same screens render identically at 1280px before and after this unit — spot-check the overview and families pages against a screenshot taken before the change.
- A device with a home indicator does not overlap the page's bottom padding.
- The public Accounts screen's filter panel still lays out correctly at 360px and 1280px with the enlarged controls, and its type/range chips have not been pushed out of their row.
- `npm run build` passes with no new type errors from the primitive signature changes.

**Verification:** the responsive classes exist and are applied to the primitives; desktop rendering is visually unchanged; input focus on a mobile viewport does not trigger zoom.

### U2. Dashboard shell and sticky navigation

**Goal:** Make the header and tab strip usable and reachable on a phone, so a user deep in a long list can switch sections without scrolling to the top.

**Requirements:** R3, R5, R6, R11. Implements KTD6.

**Dependencies:** U1.

**Files:**
- `src/dashboard/Dashboard.tsx`
- `src/styles.css` — `.dashboard-tabs` extensions

**Approach:**

1. Make the `<header>` sticky at the top with a z-index above page content, and add top safe-area padding.
2. Collapse the header's action row below 700px. The username/role line, the back-to-site link, change-password, and logout currently wrap onto multiple lines at 360px; below the breakpoint the two ghost buttons become icon-sized or move behind a single overflow control, and the identity line truncates rather than wrapping.
3. Give `.dashboard-tabs` a scroll affordance: an edge fade indicating more tabs, `scroll-snap-type: x proximity` on the strip with `scroll-snap-align: start` on the buttons, and `-webkit-overflow-scrolling: touch`.
4. Scroll the active tab into view when `tab` changes, so selecting a tab that was partly off-screen brings it fully in.
5. Raise the tab buttons to a 44px minimum target. The existing `src/styles.css:672` rule shrinks them below 520px with `!important`; that rule must be reconciled with the new floor rather than left to fight it.
6. Reduce `<main>`'s horizontal padding below 700px so content gets more of a narrow screen, and add bottom safe-area padding.

**Patterns to follow:** `src/components/BottomNav.tsx` for `env(safe-area-inset-bottom)` usage; `src/styles.css:634-639` for the existing tab-strip rules being extended.

**Test scenarios:**
- At 360px, scrolled to the bottom of the families list, the tab strip is still visible and tappable.
- The tab strip scrolls horizontally with all seven tabs present (admin), and reads correctly with only four (editor) — no stranded empty space, no fade shown when nothing is off-screen.
- Selecting a tab that starts partly off-screen scrolls it fully into view.
- Each tab button measures at least 44px tall at 360px and at 320px.
- The header's action controls stay on one line at 360px and do not overlap the identity text.
- At 1280px the header and tab strip are visually unchanged from today.

**Verification:** navigation is reachable from any scroll position at mobile widths for both roles, and desktop rendering is unchanged.

### U3. Login and auth dialogs

**Goal:** Make the entry path and the two auth overlays comfortable on a phone, including the on-screen-keyboard case.

**Requirements:** R1, R2, R4, R5.

**Dependencies:** U1.

**Files:**
- `src/dashboard/Login.tsx`
- `src/auth/MfaChallenge.tsx`
- `src/auth/MfaEnrollment.tsx`
- `src/auth/StepUpDialog.tsx`
- `src/dashboard/ChangePassword.tsx`

**Approach:** the login card is already `maxWidth: 420` with `width: '100%'`, so it fits; the work is the inputs (covered by U1's `.filter-input` change, verified here) and the modals. Modals use `position: fixed` with `alignItems: 'center'`, which pushes the card off-screen when the keyboard opens on a short viewport — switch to a scrollable overlay with `align-items: flex-start` and top padding below 700px, and cap the card at `max-height` with internal scroll. `pageStyle` uses `minHeight: '100vh'`, which on mobile browsers includes the collapsing URL bar; use `100dvh` with a `100vh` fallback.

**Patterns to follow:** `StepUpDialog`'s overlay/card shape at `src/auth/StepUpDialog.tsx:43-44` is the canonical modal in this codebase — keep both modals consistent with it.

**Test scenarios:**
- Logging in at 360px with the on-screen keyboard open keeps both fields and the submit button reachable.
- The MFA code field accepts input without the viewport zooming, and `autoComplete="one-time-code"` still offers the SMS/authenticator suggestion.
- The change-password modal at 360px with the keyboard open scrolls to reveal the save button rather than clipping it.
- The step-up dialog's three stacked buttons each meet the 44px target.
- The login page fills the screen with no gap under the fold when the mobile URL bar collapses.

**Verification:** login, MFA challenge, MFA enrollment, step-up, and change-password all complete at 360px with the keyboard open.

### U4. Overview

**Goal:** Make the monthly summary readable and its actions usable on a phone.

**Requirements:** R1, R2, R5, R7, R11.

**Dependencies:** U2.

**Files:** `src/dashboard/OverviewAdmin.tsx`

**Approach:** the eleven KPI cards use `repeat(auto-fit, minmax(165px, 1fr))`, which already collapses to two columns at 360px — keep it, but check the longest Bangla labels for overflow inside a 165px cell. The page-head action group (month picker at a fixed `width: 170`, plus up to three buttons) wraps badly; apply `.admin-action-group` so the controls stack full-width below 700px and the month input goes fluid. The finance-settings input has the same fixed `width: 180`. The two bottom panels use `minmax(min(100%, 360px), 1fr)`, which is already correct. Their rows have no `flexWrap` and no explicit label, so apply `.admin-card-row`.

**Test scenarios:**
- All eleven KPI cards render two-up at 360px with no label clipped or overflowing its card.
- The month picker, the two navigation buttons, and the admin-only backup button are each full-width and tappable at 360px, and return to an inline row at 1280px.
- The recent-transactions and overdue-families rows show description, date, category, and amount without truncation at 360px.
- The finance-settings field and its save button stack rather than overflow, and saving still works.
- An editor sees the same layout minus the backup button and finance settings, with no gap where they were.
- Downloading a backup on a mobile viewport produces the file.

**Verification:** every overview figure and control is readable and operable at 360px; layout at 1280px is unchanged.

### U5. Transactions and filters

**Goal:** Make ledger entry, filtering, and row actions work on a phone.

**Requirements:** R1, R2, R5, R7.

**Dependencies:** U2.

**Files:**
- `src/dashboard/TransactionsAdmin.tsx`
- `src/components/TxnFilters.tsx` — shared with the public Accounts screen

**Approach:** the transaction row at `TransactionsAdmin.tsx:254` is a flex row with an icon, a flexible text block, an amount, and up to two action buttons, with **no** `flexWrap` — it overflows at 360px rather than wrapping. Apply `.admin-card-row` so it stacks with the amount and actions on their own line. The entry form's `minmax(150px, 1fr)` grid is already fluid; move it to `.admin-form-grid` for consistency. The page-head action group needs `.admin-action-group`. In `TxnFilters`, the three type chips use `flex: 1` which squeezes the Bangla labels at 360px, and the four range-mode chips use `flex: 'none'` with `padding: '9px 14px'` — both need a mobile-width check and a 44px target floor. The custom from/to date pair sits side by side at `flex: 1`; below 520px it should stack.

**Test scenarios:**
- A transaction row at 360px shows description, date, party, category, amount, and both action buttons with no horizontal overflow.
- The edit and void buttons each meet the 44px target and are far enough apart not to be mis-tapped.
- Adding a transaction at 360px completes: every field in the form is reachable, the datalist for category still offers suggestions, and saving works.
- The filter panel's type chips show their full Bangla labels at 360px without clipping.
- Custom date range: the from and to fields are both usable at 360px and at 320px.
- The four summary stat cards render two-up at 360px via `.admin-stat-grid`, and four-up at 1280px.
- Family-linked transactions still render without edit/void actions, and the row layout does not leave a gap where they would be.
- CSV export still downloads from a mobile viewport.
- The public Accounts screen — which renders the same `TxnFilters` — still filters correctly at 360px and 1280px after the chip and date-range changes, logged out.

**Verification:** a transaction can be added, filtered to, edited, and voided entirely at 360px, and the public ledger screen's filter panel is unbroken.

### U6. Families list and filter bar

**Goal:** Make the household roster searchable and scannable on a phone.

**Requirements:** R1, R2, R5, R7.

**Dependencies:** U2.

**Files:**
- `src/dashboard/FamiliesAdmin.tsx` — list view only; the detail view is U7
- `src/components/ContributionMetricsPanel.tsx` — shared with the public Families screen

**Approach:** the five-control filter grid uses `minmax(min(100%, 180px), 1fr)` and already collapses correctly — verify only. The `familyRow` style at `FamiliesAdmin.tsx:548` is the main problem: a flex row with `flex: '1 1 210px'` plus fixed `minWidth: 100` and `minWidth: 94` cells plus a chip plus a chevron, with `flexWrap: 'wrap'` — at 360px this wraps into three or four ragged lines with the `চাঁদা` and `বকেয়া` mini-labels detached from their values. Apply `.admin-card-row` so the contribution and outstanding amounts stack as labeled fields and the status chip sits with the name. The page-head action group (CSV import, CSV export, new family) needs `.admin-action-group`. The metrics panel's `minmax(min(100%, 280px), 1fr)` grid is already fluid; check the five chart blocks at 360px — the donut is a fixed 108px and its legend sits beside it, which may need to stack.

**Test scenarios:**
- A family row at 360px shows name, code, address, phone, member count, contribution amount and period, outstanding amount, and status — each labeled — with no sideways scroll.
- Tapping anywhere on a family row opens its detail; the whole card remains one tap target.
- All five filters are usable at 360px, and changing one re-queries as it does today.
- The three page actions stack full-width for an admin; an editor sees only CSV export, correctly sized.
- The donut chart and its legend are both legible at 360px; the grouped-bar and line charts scale without clipping their labels.
- CSV import via the hidden file input still opens the mobile file picker and imports.
- At 1280px, rows render as today's single-line layout.
- The public Families screen — which renders the same `ContributionMetricsPanel` — shows all five charts correctly at 360px and 1280px, logged out.

**Verification:** a household can be found by search or filter and opened at 360px, and the public contribution charts are unbroken.

### U7. Family detail, members, and payment recording

**Goal:** Make the highest-frequency admin task — recording a contribution payment — completable on a phone, along with the rest of the household detail view.

**Requirements:** R1, R2, R5, R7. Covers AE1.

**Dependencies:** U6.

**Files:** `src/dashboard/FamiliesAdmin.tsx` — `FamilyDetailView`, `MembersSection`, `ContributionSection`, `FamilyForm`

**Approach:**

1. **Period selection grid.** `repeat(auto-fit, minmax(145px, 1fr))` gives two columns at 360px. Each cell holds a checkbox, a label, an outstanding figure, and — when selected — an allocation input. Native checkboxes render around 13px; give them an enlarged hit area, and make the whole label cell toggle selection.
2. **Compact input overrides.** `ContributionSection` spreads `{...inputStyle, minHeight: 34, padding: '5px 8px'}` at line 462 and `{...inputStyle, minHeight: 32, padding: '4px 7px'}` at line 471. Under KTD3 these inline values outrank the `.admin-input` class and would defeat the 44px floor at mobile width. Move both to modifier classes rather than inline overrides.
3. **Sticky payment total.** The running total and save button sit below the allocation fields; with several months selected on a 360px screen they fall below the fold. Keep the total and save action visible while allocations are edited.
4. **Rows.** `listRow` is used by members, payment history, and reminders. Apply `.admin-card-row`. Member rows carry two action buttons that need the 44px floor; payment history rows carry the receipt and void actions.
5. **Detail header.** The `Info` strip uses `display: flex` with `gap: 18` and `flexWrap` — four items wrap unevenly at 360px; make it a two-column grid below 700px.
6. **Period status grid** (the read-only view at line 484) uses the same `minmax(145px, 1fr)` — verify the three stacked figures per cell stay legible at that width.
7. **`FamilyForm`** uses `formGrid` at `minmax(170px, 1fr)`, which is already fluid; move it to `.admin-form-grid` and confirm the two `wide` textarea fields still span the full row.

**Execution note:** record a real payment against two periods at 360px before considering this unit done. The allocation-plus-total interaction is the part most likely to be subtly broken by reflow, and a build pass proves nothing about it.

**Test scenarios:**
- Selecting two periods, entering an allocation for each, and saving completes at 360px; the running total is visible at the moment the save button is tapped.
- Period checkboxes are tappable without zooming, and tapping the label area toggles selection.
- A period with zero outstanding is visibly disabled and cannot be selected, as today.
- The allocation input respects its `max` of the period's outstanding amount, unchanged.
- Member add, edit, and remove all complete at 360px; the edit form's five fields stack without overflow.
- Payment history rows show amount, method, date, allocations, and reference at 360px, and voided payments still render dimmed with their reason.
- The reminder form's period select, note field, and save button are all usable at 360px.
- The household header shows name, status chip, code, head, phone, address, and the four info fields without overlap at 360px.
- At 1280px the detail view renders as today.

**Verification:** a payment can be recorded against multiple periods, a member added, and a reminder logged, all at 360px.

### U8. Billing documents and prayer times

**Goal:** Fix the two screens with hard-coded widths that overflow a phone viewport outright.

**Requirements:** R1, R2, R5, R7.

**Dependencies:** U2.

**Files:**
- `src/dashboard/BillingDocumentsAdmin.tsx`
- `src/dashboard/PrayerTimesAdmin.tsx`

**Approach:**

The document inline editor at `BillingDocumentsAdmin.tsx:176` uses `gridTemplateColumns: 'minmax(160px, 220px) minmax(220px, 1fr)'` — a fixed two-column grid with a 380px minimum, which overflows a 360px viewport. Replace with `.admin-form-grid`. The upload form's `minmax(210px, 1fr)` is fluid and fine. The document row is a flex with a 46px icon, a `minWidth: 190` text block, and three action buttons — apply `.admin-card-row` and the 44px button floor. The list header puts a title and a `width: min(100%, 290px)` search field on one line; below 700px they should stack.

`PrayerTimesAdmin` lays out each prayer as a flex row of four fixed-width blocks: a 90px name column plus three 90px inputs plus a `minWidth: 140` note — roughly 500px, so at 360px it wraps into a confusing stack where labels and values separate. Restructure each prayer as a card with the name as a heading and the three fields in `.admin-form-grid`.

**Test scenarios:**
- Editing a document's date and note at 360px shows both fields and both buttons with no horizontal overflow.
- The document row shows filename, date, size, uploader, and note, plus all three actions, at 360px; long filenames wrap rather than overflow (`overflowWrap: 'anywhere'` is already set — confirm it survives the restack).
- Uploading a PDF and a photo from a phone both work, and the file-type and 15MB size validations still fire with their existing messages.
- Downloading a document from a mobile viewport produces the file.
- Each prayer row at 360px shows the prayer name, its Arabic name, and the period, time, and note fields each with a visible label.
- Editing and saving prayer times completes at 360px, and the saved confirmation appears.
- The Jumu'ah field's `maxWidth: 320` card does not leave awkward dead space at 360px.
- At 1280px both screens render as today.

**Verification:** a document can be uploaded, its metadata edited, and downloaded, and prayer times edited and saved — all at 360px with no horizontal overflow.

### U9. Users and audit history

**Goal:** Make user administration operable and the audit log readable on a phone, including the restack of the only real table in the dashboard.

**Requirements:** R1, R2, R5, R7, R8, R11. Covers AE3. Implements KTD5.

**Dependencies:** U2.

**Files:**
- `src/dashboard/UsersAdmin.tsx`
- `src/dashboard/AuditAdmin.tsx`
- `src/styles.css` — the table restack rules

**Approach:**

`UsersAdmin`'s page head at line 78 has no `flexWrap`, so the title and add button collide at narrow widths — apply `.admin-page-head`. The user row carries a role `<select>` sized `width: 'auto', padding: '6px 8px', fontSize: 12.5` inline, plus a status chip and two action buttons; the inline font size defeats the 16px floor per KTD3, so move it to a modifier class. Apply `.admin-card-row` so role, status, and actions stack under the username. The password reset uses `prompt()` — that is U10's work; leave the call in place here and only fix the layout.

`AuditAdmin` is the KTD5 case. Add explicit `role` attributes to the table, `thead`, `tbody`, `tr`, `th`, and `td` elements so semantics survive `display: block`. Add a `data-label` to each `<td>` carrying its column heading. Add a `@media (max-width: 699px)` block in `src/styles.css` that sets the table elements to `display: block`, renders `td::before { content: attr(data-label) }` as the field label, and drops `min-width: 720px`. Keep `min-width: 720px` and `.admin-scroll` between 700px and 859px, and the full table above. The details cell renders `JSON.stringify(..., null, 2)` in a `maxWidth: 360` `pre-wrap` block, which needs a mobile width cap and may warrant collapsing long payloads.

**Test scenarios:**
- Each audit entry at 360px shows date/time, user, action, subject, and details, each with a visible label, with no sideways scroll.
- A long JSON details payload wraps within the viewport rather than forcing overflow.
- At 1280px the audit view is a column-aligned table identical to today's.
- A screen reader reports the desktop view as a table with column headers, and the mobile view as structured rows rather than an unlabeled block — the added roles are what this checks.
- The audit empty state and loading state both render correctly at 360px.
- A user row at 360px shows username, created date, role selector, active status, and both action buttons, each tappable at 44px.
- Changing a user's role from the mobile select persists, and the list reloads.
- Adding a user at 360px completes: all three form fields and both buttons are reachable.
- Deactivating and reactivating a user works at 360px.

**Verification:** the audit log is fully readable at 360px without horizontal scrolling and still renders as a semantic table at 1280px; user administration completes at 360px.

### U10. Receipt printing and prompt replacement

**Goal:** Replace the three interactions that assume a desktop browser, so no admin task dead-ends on a phone.

**Requirements:** R9, R10, R12. Covers AE4. Implements KTD7, KTD8.

**Dependencies:** U7, U9.

**Files:**
- `src/dashboard/FamiliesAdmin.tsx` — `printReceipt`, and the void-payment flow
- `src/dashboard/UsersAdmin.tsx` — `resetPw`
- `src/styles.css` — the `@media print` block

**Approach:**

1. **Receipt.** Replace `printReceipt`'s `window.open` plus `document.write` with a print-only section rendered inside the dashboard document, populated from the same family and payment data, followed by `window.print()`. Add an `@media print` block in `src/styles.css` that hides the app chrome and shows only the receipt section. The receipt's content — masjid name, payment id, household, date, method, reference, per-period allocation table, total, note, signature line — stays exactly as it is today per R12; only the rendering path changes. The existing `escapeHtml` helper becomes unnecessary once the receipt is React-rendered rather than assembled as an HTML string; remove it if nothing else uses it.
2. **Void reason.** `voidPayment` collects its required reason through `prompt()`. Replace with a small modal reusing the `StepUpDialog` overlay shape: a labeled textarea, a confirm button disabled until non-empty, and a cancel. The existing empty-reason guard and the `api.voidFamilyPayment` call are unchanged.
3. **Password reset.** `resetPw` collects the new password through `prompt()`, which also means it renders in plain text. Replace with a modal carrying a labeled password field, the same six-character minimum stated as visible helper text, and the existing success and error `alert()` calls converted to inline messages within the modal.

**Execution note:** the receipt is the one place a regression is invisible until someone needs a paper record. Print to PDF from both a desktop and a mobile viewport and compare the output against a receipt generated before the change.

**Test scenarios:**
- Tapping the receipt action on a phone renders the receipt at phone width, reaches the print/share sheet, and leaves the dashboard on screen behind it.
- The printed receipt contains the same fields and figures as today's popup version, verified against a before-and-after PDF.
- Printing from a desktop browser produces the same output as today.
- Only the receipt appears in print output — no header, no tab strip, no page chrome.
- A receipt with several period allocations lays them out as a readable table on both viewports.
- Voiding a payment at 360px: the reason modal opens, refuses to confirm on empty input, and records the reason against the payment.
- Cancelling the void modal leaves the payment untouched.
- Resetting a user's password at 360px: the modal opens, the field is a masked password input, a short password surfaces the server's existing error inline, and a valid one succeeds.
- No `window.prompt` call remains anywhere under `src/`.

**Verification:** a receipt prints correctly from a phone, and both former `prompt()` flows complete through in-page forms.

### U11. End-to-end mobile task sweep

**Goal:** Prove the Goal Capsule — that a full committee workday can be done from a phone — and catch the reflow gaps that per-screen work misses.

**Requirements:** R1, R2, R3, R5, R6, R11. Covers AE1 through AE5.

**Dependencies:** U3, U4, U5, U8, U10.

**Files:** none — verification only. Any defect this unit finds is fixed in the unit that owns the screen.

**Approach:** run the Goal Capsule's task list end to end at 360px as an admin, then the editor-visible subset as an editor, then repeat the highest-risk screens at 320px, 390px, 768px, and 1280px. Record the sweep's outcome so the reader knows what was actually exercised rather than assumed.

**Execution note:** this is the unit that makes the "do all the work from a phone" claim honest. Run it against the real dev server, not against reasoning about the CSS.

**Test scenarios:**
- Full admin pass at 360px: log in with MFA, read the overview, record an income entry, filter the ledger to it, find a household, record a payment across two months, print its receipt, add a member, log a reminder, upload a document, edit prayer times, reset a user's password, read the audit log, change own password, log out.
- Editor pass at 360px across the four visible tabs, confirming no admin-only control is reachable and no layout gap appears where one was removed.
- No screen produces page-level horizontal scrolling at 320px.
- No screen produces page-level horizontal scrolling at 430px.
- At 768px every screen renders in its tablet arrangement with no broken intermediate state between the 700px and 860px rules.
- At 1280px every screen matches its pre-change appearance.
- With the on-screen keyboard open on a short viewport, no form's submit control is unreachable.
- Logged-out pass over the public site's five screens at 360px and 1280px, confirming the three shared surfaces named in System-Wide Impact still render correctly and nothing else moved.
- Browser console shows no new errors or React warnings across the full pass.

**Verification:** every task in the Goal Capsule completes at 360px for the role permitted to perform it, the public site is unregressed, and the sweep's result is reported with the screens exercised and any defects found.

---

## Verification Contract

| Gate | Command | Applies to |
|---|---|---|
| Typecheck and build | `npm run build` | all units |
| Browser verification | dev server via `.claude/launch.json`, at 320 / 360 / 390 / 768 / 1280px | all units |
| Server tests | `npm --prefix server test` | regression check before landing |
| Infrastructure tests | `npm run test:infra` | regression check before landing |

The frontend has no test runner and this plan does not add one. `npm run build` runs `tsc -b` and is the only automated gate; behavioral coverage is the browser scenarios each unit names. Do not report a unit verified on a passing build alone.

The dev server needs the API running alongside it. Per `README.md` the API is started from `server/` and Vite proxies `/api` to it; note that `vite.config.ts:8` points the proxy at port 3002 while the README documents 3001, so check which one the local API is actually on before concluding a screen is broken.

**Server and infra suites are regression checks only** — this plan changes no server code, so any failure there is either pre-existing or a signal that something outside the plan's scope was touched. The prior plan recorded two environmental failures on Windows as the baseline: `test/litestream-config.test.js` (a regex expecting `\n` against a CRLF checkout) and `test/restore.integration.test.js` (`EPERM` creating a symlink without Developer Mode). Re-measure the baseline before starting rather than assuming it still holds.

Three invariants to re-check before landing:

- **Desktop is unchanged.** R11 is the easiest requirement to break silently. Capture screenshots of all eleven screens at 1280px before U1 and compare after U11.
- **No behavior changed.** R12 means every API call, validation rule, permission check, and piece of copy is the same as before. A reflow that also "fixes" a label or relaxes a validation is out of scope.
- **The public site still works.** Three components cross the boundary (System-Wide Impact), so the logged-out site is part of the regression surface, not adjacent to it. Screenshot the Accounts and Families screens at 360px and 1280px before U1 alongside the dashboard set.

---

## Definition of Done

**Global**

- Every task in the Goal Capsule completes at 360px for the role permitted to perform it.
- No dashboard screen scrolls horizontally at any width from 320px to 1280px.
- No text-entry control computes below 16px at mobile widths, and no interactive control presents a target smaller than 44x44 CSS px there.
- The audit history reads as labeled stacked entries on a phone and as a semantic table on a desktop.
- A receipt prints correctly from a phone without leaving the dashboard.
- No `window.prompt` call remains under `src/`.
- All eleven screens at 1280px match their pre-change screenshots.
- The public Accounts and Families screens render correctly at 360px and 1280px after the shared-component changes.
- No server, API, schema, permission, validation, or copy change is present in the diff.
- `npm run build` passes, and the server and infra suites show no failures beyond the re-measured baseline.
- Code from approaches that did not work out is removed, not left in the diff.

**Per unit**

| Unit | Done when |
|---|---|
| U1 | The `.admin-*` classes exist and govern the primitives; input focus does not zoom on iOS; every primitive button meets 44px at mobile width; desktop rendering is unchanged |
| U2 | Navigation is reachable from any scroll position at 360px for both roles, and the header's actions fit one line |
| U3 | Login, both MFA flows, step-up, and change-password all complete at 360px with the keyboard open |
| U4 | All eleven KPIs and every overview control are readable and operable at 360px |
| U5 | A transaction can be added, filtered to, edited, and voided entirely at 360px |
| U6 | A household can be found by search or filter and opened at 360px, with every roster field labeled and visible |
| U7 | A payment is recorded against two periods at 360px with the total visible at save time; members and reminders also complete |
| U8 | Document upload, metadata edit, and download complete at 360px, and prayer times edit and save with no overflow |
| U9 | The audit log reads without horizontal scrolling at 360px and stays a semantic table at 1280px; user administration completes at 360px |
| U10 | A receipt prints from a phone matching the pre-change output, and both former prompt flows complete in-page |
| U11 | The full admin and editor passes plus the logged-out public pass are run and their outcome reported, naming the screens exercised and any defects found |

---

## Risks & Dependencies

- **No frontend test runner, and this change is entirely frontend.** `tsc -b` proves the types compile and nothing about whether a screen reflows correctly. Every requirement in this plan is verified by a human looking at a browser. This is the largest quality risk, and U11 exists to bound it.
- **Desktop regression is silent.** Eleven screens change and R11 says none of them may look different above 860px. Without before-screenshots taken at U1, a density regression will not be noticed until someone opens the dashboard on a laptop.
- **The public site is inside the blast radius.** `TxnFilters`, `ContributionMetricsPanel`, and the `.filter-input` / `.filter-select` classes are shared, so "dashboard-only" is not a property the diff has. A change that reads as safe in the dashboard can regress a screen every visitor sees, without ever appearing in a dashboard test scenario. System-Wide Impact names all three; the risk is a fourth being found late.
- **Inline-style precedence will bite more than once.** KTD3 covers the known cases — the compact input overrides in `ContributionSection` and the inline select sizing in `UsersAdmin` — but the dashboard has roughly 25 spread-with-override call sites and others may surface during implementation. The symptom is a control that ignores its mobile rule; the fix is to move the override into a modifier class, not to add `!important`.
- **Browser-emulated viewports are not phones.** Chrome DevTools device mode does not reproduce iOS Safari's focus-zoom behaviour, its `100dvh` handling, or safe-area insets. R4 and R6 in particular are approximated locally and genuinely confirmed only on a device, which the Goal Capsule's tail explicitly places outside this plan.
- **Bangla label lengths are the hidden constraint.** Several labels are considerably longer than an English equivalent, and the narrow-column checks throughout this plan exist because of it. A layout that fits at 360px with a short label may clip with a long one.

---

## Sources & Research

- `src/styles.css:633-674` — the existing admin responsive block this plan extends: `.dashboard-tabs`, `.admin-stat-grid`, `.admin-two-col`, `.admin-row`, `.admin-scroll`, `.admin-hide-mobile`, and the 700px / 520px queries.
- `src/styles.css:568-610` — the public site's 860px desktop block, the model for how desktop overrides are grouped.
- `src/components/BottomNav.tsx:24` — the only existing `env(safe-area-inset-*)` usage in the codebase.
- `README.md:32-33` — the stated project convention: single-column phone frame below 860px, "pure CSS `@media`, see `src/styles.css`". KTD1 follows this rather than introducing a second styling system.
- `index.html:5` — `viewport-fit=cover` is already set, which is why safe-area padding is required rather than optional.
- `docs/plans/2026-08-03-001-feat-family-contribution-transparency-plan.md` — establishes this repo's execution profile for frontend work (no test runner; build plus named browser scenarios) and records the Windows server-test baseline this plan carries forward.
- `src/dashboard/FamiliesAdmin.tsx:536-543` — `printReceipt`. The generated HTML has no viewport meta tag, so a phone lays it out at the ~980px default; the `width=720,height=780` window features are ignored on mobile, which opens a full tab rather than a sized window.
- `src/dashboard/AuditAdmin.tsx:43` — the only real `<table>` in the dashboard, at `minWidth: 720` inside an `overflowX: auto` container.
- `src/dashboard/BillingDocumentsAdmin.tsx:176` — the fixed two-column editor grid with a ~380px minimum, the clearest hard overflow at 360px.
- `src/dashboard/PrayerTimesAdmin.tsx:51-67` — three fixed 90px columns plus a 140px minimum in one flex row.
- `src/components/TxnFilters.tsx:20-31`, `src/dashboard/accountingUi.tsx:6-28`, `src/dashboard/ui.ts:20-42` — the shared style primitives whose font sizes (13-14px) and button heights (~28-30px) drive KTD9 and KTD10.
- `src/screens/Accounts.tsx:101` and `src/screens/Families.tsx:146` — the public renders of `TxnFilters` and `ContributionMetricsPanel`. These two call sites are why the System-Wide Impact section exists; without them the plan would treat the public site as untouched.
- WCAG 2.2 SC 2.5.5 Target Size (Enhanced, AAA) specifies 44x44 CSS px; SC 2.5.8 Target Size (Minimum, AA) specifies 24x24. Apple's Human Interface Guidelines specify 44pt and Material Design specifies 48dp. KTD10 takes 44 as the figure satisfying all of them.
