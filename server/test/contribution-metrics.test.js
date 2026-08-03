import test from 'node:test'
import assert from 'node:assert/strict'

import {
  collectionOverTime,
  collectionProgress,
  contributionMetrics,
  houseBreakdown,
  statusBreakdown,
  tierBreakdown,
} from '../contribution-metrics.js'

const summary = (overrides = {}) => ({
  amount: 1200,
  address: 'সরকারবাড়ী',
  status: 'unpaid',
  expected: 1200,
  paid: 0,
  outstanding: 1200,
  ...overrides,
})

const payment = (date, amount, overrides = {}) => ({
  payment_date: date, amount, voided_at: null, ...overrides,
})

test('collection progress reports zero rather than NaN before any payment exists', () => {
  const progress = collectionProgress([summary(), summary({ amount: 700, expected: 700, outstanding: 700 })])
  assert.equal(progress.expected, 1900)
  assert.equal(progress.collected, 0)
  assert.equal(progress.outstanding, 1900)
  assert.equal(progress.collectionRate, 0)
  assert.equal(progress.households, 2)
})

test('collection progress over an empty roster returns zeros without dividing by zero', () => {
  const progress = collectionProgress([])
  assert.deepEqual(progress, { expected: 0, collected: 0, outstanding: 0, collectionRate: 0, households: 0 })
})

test('collection progress rounds the rate to one decimal place', () => {
  const progress = collectionProgress([summary({ expected: 300, paid: 100, outstanding: 200 })])
  assert.equal(progress.collectionRate, 33.3)
})

test('a year with no periods contributes zero expected and no division error', () => {
  // Families whose plan starts in a later year generate no periods, so every
  // total is zero for the requested year.
  const progress = collectionProgress([summary({ expected: 0, paid: 0, outstanding: 0 })])
  assert.equal(progress.expected, 0)
  assert.equal(progress.collectionRate, 0)
})

test('status breakdown counts each contribution state', () => {
  const counts = statusBreakdown([
    summary({ status: 'paid' }),
    summary({ status: 'paid' }),
    summary({ status: 'partial' }),
    summary({ status: 'overdue' }),
    summary({ status: 'not_due' }),
    summary({ status: 'unpaid' }),
  ])
  assert.deepEqual(counts, { paid: 2, partial: 1, unpaid: 1, overdue: 1, not_due: 1 })
})

test('status breakdown reports every state as zero for an empty roster', () => {
  assert.deepEqual(statusBreakdown([]), { paid: 0, partial: 0, unpaid: 0, overdue: 0, not_due: 0 })
})

test('tier breakdown splits totals by amount and sums back to the overall total', () => {
  const summaries = [
    summary({ amount: 1200, expected: 1200, paid: 1200, outstanding: 0 }),
    summary({ amount: 1200, expected: 1200, paid: 0, outstanding: 1200 }),
    summary({ amount: 700, expected: 700, paid: 350, outstanding: 350 }),
  ]
  const tiers = tierBreakdown(summaries)
  assert.deepEqual(tiers.map((tier) => tier.key), [1200, 700])
  assert.deepEqual(
    tiers.map((tier) => [tier.households, tier.expected, tier.collected, tier.outstanding]),
    [[2, 2400, 1200, 1200], [1, 700, 350, 350]],
  )
  const overall = collectionProgress(summaries)
  assert.equal(tiers.reduce((sum, tier) => sum + tier.expected, 0), overall.expected)
  assert.equal(tiers.reduce((sum, tier) => sum + tier.collected, 0), overall.collected)
})

test('tier breakdown carries a per-tier collection rate', () => {
  const [tier] = tierBreakdown([summary({ expected: 1000, paid: 250, outstanding: 750 })])
  assert.equal(tier.collectionRate, 25)
})

test('house breakdown groups by exact address and gives a unique address its own group', () => {
  const houses = houseBreakdown([
    summary({ address: 'সরকারবাড়ী', paid: 1200, outstanding: 0 }),
    summary({ address: 'সরকারবাড়ী' }),
    summary({ address: 'ফকিরবাড়ী' }),
  ])
  const byKey = Object.fromEntries(houses.map((house) => [house.key, house.households]))
  assert.deepEqual(byKey, { 'সরকারবাড়ী': 2, 'ফকিরবাড়ী': 1 })
})

test('house breakdown keeps households with a blank address in their own group', () => {
  const houses = houseBreakdown([summary({ address: '' }), summary({ address: null })])
  assert.equal(houses.length, 1)
  assert.equal(houses[0].households, 2)
})

test('the monthly series accumulates across months', () => {
  const series = collectionOverTime([payment('2026-03-10', 500), payment('2026-06-02', 300)], 2026)
  assert.equal(series.length, 12)
  assert.equal(series[2].amount, 500)
  assert.equal(series[2].cumulative, 500)
  assert.equal(series[4].cumulative, 500, 'carries forward through a month with no payments')
  assert.equal(series[5].cumulative, 800)
  assert.equal(series[11].cumulative, 800)
})

test('the monthly series never decreases', () => {
  const series = collectionOverTime([payment('2026-01-05', 100), payment('2026-09-09', 50)], 2026)
  for (let index = 1; index < series.length; index += 1) {
    assert.ok(series[index].cumulative >= series[index - 1].cumulative)
  }
})

test('voided payments are excluded from the monthly series', () => {
  const series = collectionOverTime([
    payment('2026-03-10', 500),
    payment('2026-03-11', 900, { voided_at: '2026-03-12T00:00:00.000Z' }),
  ], 2026)
  assert.equal(series[2].amount, 500)
  assert.equal(series[11].cumulative, 500)
})

test('payments from another year are excluded from the series', () => {
  const series = collectionOverTime([payment('2025-03-10', 500), payment('2026-03-10', 200)], 2026)
  assert.equal(series[2].amount, 200)
})

test('a malformed payment date is skipped rather than throwing', () => {
  const series = collectionOverTime([payment('', 500), payment(null, 500), payment('2026-13-01', 500)], 2026)
  assert.equal(series[11].cumulative, 0)
})

test('an all-zero year still returns twelve points so the chart can render a baseline', () => {
  const series = collectionOverTime([], 2026)
  assert.equal(series.length, 12)
  assert.ok(series.every((point) => point.cumulative === 0))
})

test('contributionMetrics returns all five shapes', () => {
  const metrics = contributionMetrics({
    summaries: [summary({ status: 'paid', paid: 1200, outstanding: 0 })],
    payments: [payment('2026-04-01', 1200)],
    year: 2026,
  })
  assert.equal(metrics.year, 2026)
  assert.equal(metrics.progress.collectionRate, 100)
  assert.equal(metrics.statuses.paid, 1)
  assert.equal(metrics.tiers.length, 1)
  assert.equal(metrics.houses.length, 1)
  assert.equal(metrics.monthly.length, 12)
})

test('contributionMetrics over an empty roster returns empty structures rather than throwing', () => {
  const metrics = contributionMetrics({ summaries: [], payments: [], year: 2026 })
  assert.equal(metrics.progress.expected, 0)
  assert.deepEqual(metrics.tiers, [])
  assert.deepEqual(metrics.houses, [])
  assert.equal(metrics.monthly.length, 12)
})
