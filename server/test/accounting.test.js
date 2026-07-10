import test from 'node:test'
import assert from 'node:assert/strict'

import {
  calculatePeriodSummary,
  generateContributionPeriods,
  validatePaymentAllocations,
} from '../accounting.js'

test('generates monthly periods for a year with a configured due day', () => {
  const periods = generateContributionPeriods({ frequency: 'monthly', year: 2026, amount: 100, dueDay: 15 })

  assert.equal(periods.length, 12)
  assert.deepEqual(periods[0], {
    period_key: '2026-01',
    label: 'জানুয়ারি 2026',
    due_date: '2026-01-15',
    expected: 100,
  })
  assert.equal(periods[11].period_key, '2026-12')
})

test('generates one annual period using the plan start month and due day', () => {
  const periods = generateContributionPeriods({ frequency: 'annual', year: 2026, amount: 1200, dueDay: 10, startDate: '2025-04-01' })

  assert.deepEqual(periods, [{
    period_key: '2026',
    label: '2026',
    due_date: '2026-04-10',
    expected: 1200,
  }])
})

test('never makes the first monthly or annual due date earlier than the plan start date', () => {
  const monthly = generateContributionPeriods({
    frequency: 'monthly',
    year: 2026,
    amount: 40,
    dueDay: 10,
    startDate: '2026-07-20',
  })
  const annual = generateContributionPeriods({
    frequency: 'annual',
    year: 2026,
    amount: 40,
    dueDay: 10,
    startDate: '2026-12-31',
  })

  assert.equal(monthly[0].period_key, '2026-07')
  assert.equal(monthly[0].due_date, '2026-07-20')
  assert.equal(monthly[1].due_date, '2026-08-10')
  assert.equal(annual[0].due_date, '2026-12-31')
})

test('calculates partial payment status and outstanding amount', () => {
  assert.deepEqual(calculatePeriodSummary(100, 40), {
    expected: 100,
    paid: 40,
    outstanding: 60,
    status: 'partial',
  })
})

test('marks unpaid periods overdue or not due using the due date', () => {
  assert.equal(calculatePeriodSummary(100, 0, '2026-01-15', '2026-02-01').status, 'overdue')
  assert.equal(calculatePeriodSummary(100, 0, '2026-03-15', '2026-02-01').status, 'not_due')
})

test('accepts a payment allocated across multiple periods', () => {
  const allocations = validatePaymentAllocations(150, [
    { period_key: '2026-01', amount: 100 },
    { period_key: '2026-02', amount: 50 },
  ], new Map([
    ['2026-01', 100],
    ['2026-02', 100],
  ]))

  assert.deepEqual(allocations, [
    { period_key: '2026-01', amount: 100 },
    { period_key: '2026-02', amount: 50 },
  ])
})

test('rejects allocation beyond a period outstanding amount', () => {
  assert.throws(
    () => validatePaymentAllocations(110, [{ period_key: '2026-01', amount: 110 }], new Map([['2026-01', 100]])),
    /outstanding/i,
  )
})
