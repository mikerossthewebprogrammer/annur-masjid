// Aggregations behind the contribution dashboards. Pure functions over rows the
// caller has already loaded, so both the admin and the public endpoint compute
// their figures here and cannot report different numbers for the same year.

const MONTHS = 12

function percent(part, whole) {
  // Every ratio here can be asked before a single payment exists.
  if (!whole) return 0
  return Math.round((part / whole) * 1000) / 10
}

function emptyTotals() {
  return { expected: 0, collected: 0, outstanding: 0 }
}

function addTotals(target, summary) {
  target.expected += summary.expected
  target.collected += summary.paid
  target.outstanding += summary.outstanding
}

function withRate(totals) {
  return { ...totals, collectionRate: percent(totals.collected, totals.expected) }
}

// Groups summaries under a caller-chosen key, preserving totals, household
// count, and a per-group collection rate.
function groupBy(summaries, keyOf) {
  const groups = new Map()
  for (const summary of summaries) {
    const key = keyOf(summary)
    if (!groups.has(key)) groups.set(key, { key, households: 0, ...emptyTotals() })
    const group = groups.get(key)
    group.households += 1
    addTotals(group, summary)
  }
  return [...groups.values()].map(withRate)
}

export function collectionProgress(summaries) {
  const totals = emptyTotals()
  for (const summary of summaries) addTotals(totals, summary)
  return { ...withRate(totals), households: summaries.length }
}

export function statusBreakdown(summaries) {
  const counts = { paid: 0, partial: 0, unpaid: 0, overdue: 0, not_due: 0 }
  for (const summary of summaries) {
    if (counts[summary.status] === undefined) counts[summary.status] = 0
    counts[summary.status] += 1
  }
  return counts
}

export function tierBreakdown(summaries) {
  return groupBy(summaries, (summary) => summary.amount)
    .sort((a, b) => b.key - a.key)
}

export function houseBreakdown(summaries) {
  return groupBy(summaries, (summary) => summary.address || '')
    .sort((a, b) => String(a.key).localeCompare(String(b.key), 'bn'))
}

// Cumulative collection across the calendar year. Carries forward through
// months with no activity so the series only ever rises.
export function collectionOverTime(payments, year) {
  const monthly = new Array(MONTHS).fill(0)
  for (const payment of payments) {
    if (payment.voided_at) continue
    const date = String(payment.payment_date || '')
    if (date.slice(0, 4) !== String(year)) continue
    const month = Number(date.slice(5, 7))
    if (!Number.isInteger(month) || month < 1 || month > MONTHS) continue
    monthly[month - 1] += Number(payment.amount) || 0
  }
  let running = 0
  return monthly.map((amount, index) => {
    running += amount
    return { month: index + 1, amount, cumulative: running }
  })
}

// The five shapes the dashboards render. `summaries` must already be scoped to
// the households in play — callers restrict to active families so the admin and
// public surfaces agree.
export function contributionMetrics({ summaries, payments, year }) {
  return {
    year,
    progress: collectionProgress(summaries),
    statuses: statusBreakdown(summaries),
    tiers: tierBreakdown(summaries),
    houses: houseBreakdown(summaries),
    monthly: collectionOverTime(payments, year),
  }
}
