const MONTH_NAMES = [
  'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
  'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর',
]

function dueDate(year, month, dueDay) {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(Math.max(1, Number(dueDay) || 1), lastDay)).padStart(2, '0')}`
}

function dueDateNotBeforeStart(calculatedDueDate, startDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate || '')) return calculatedDueDate
  return calculatedDueDate < startDate && calculatedDueDate.slice(0, 7) === startDate.slice(0, 7)
    ? startDate
    : calculatedDueDate
}

export function generateContributionPeriods({ frequency, year, amount, startDate = null, dueDay = 1 }) {
  const numericYear = Number(year)
  const numericAmount = Number(amount)
  if (!Number.isInteger(numericYear) || numericYear < 2000 || numericYear > 2100) {
    throw new Error('Year must be between 2000 and 2100')
  }
  if (!Number.isInteger(numericAmount) || numericAmount <= 0) {
    throw new Error('Contribution amount must be a positive whole number')
  }
  if (frequency !== 'monthly' && frequency !== 'annual') {
    throw new Error('Contribution frequency must be monthly or annual')
  }

  const startsInYear = typeof startDate === 'string' && startDate.startsWith(`${numericYear}-`)
    ? Number(startDate.slice(5, 7))
    : 1
  if (startDate && Number(startDate.slice(0, 4)) > numericYear) return []

  if (frequency === 'annual') {
    const startMonth = startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? Number(startDate.slice(5, 7)) : 1
    const calculatedDueDate = dueDate(numericYear, startMonth, dueDay)
    return [{
      period_key: String(numericYear),
      label: String(numericYear),
      due_date: dueDateNotBeforeStart(calculatedDueDate, startDate),
      expected: numericAmount,
    }]
  }

  return MONTH_NAMES.map((name, index) => {
    const month = index + 1
    const paddedMonth = String(month).padStart(2, '0')
    return {
      period_key: `${numericYear}-${paddedMonth}`,
      label: `${name} ${numericYear}`,
      due_date: dueDateNotBeforeStart(dueDate(numericYear, month, dueDay), startDate),
      expected: numericAmount,
    }
  }).filter((_period, index) => index + 1 >= startsInYear)
}

export function calculatePeriodSummary(expected, paid, dueDate = null, asOfDate = new Date().toISOString().slice(0, 10)) {
  const cleanExpected = Math.max(0, Number(expected) || 0)
  const cleanPaid = Math.max(0, Number(paid) || 0)
  const outstanding = Math.max(0, cleanExpected - cleanPaid)
  let status = 'unpaid'
  if (cleanPaid >= cleanExpected && cleanExpected > 0) status = 'paid'
  else if (dueDate && dueDate < asOfDate) status = 'overdue'
  else if (cleanPaid > 0) status = 'partial'
  else if (dueDate && dueDate >= asOfDate) status = 'not_due'
  return { expected: cleanExpected, paid: cleanPaid, outstanding, status }
}

export function summarizePeriods(periods) {
  const totals = periods.reduce((sum, period) => ({
    expected: sum.expected + period.expected,
    paid: sum.paid + period.paid,
    outstanding: sum.outstanding + period.outstanding,
  }), { expected: 0, paid: 0, outstanding: 0 })
  return {
    ...totals,
    status: totals.outstanding === 0 && totals.expected > 0
      ? 'paid'
      : periods.some((period) => period.status === 'overdue')
        ? 'overdue'
        : totals.paid > 0
          ? 'partial'
          : periods.length > 0 && periods.every((period) => period.status === 'not_due') ? 'not_due' : 'unpaid',
  }
}

export function validatePaymentAllocations(paymentAmount, allocations, outstandingByPeriod) {
  const amount = Number(paymentAmount)
  if (!Number.isInteger(amount) || amount <= 0) throw new Error('Payment amount must be a positive whole number')
  if (!Array.isArray(allocations) || allocations.length === 0) throw new Error('At least one allocation is required')

  const seen = new Set()
  const clean = allocations.map((allocation) => {
    const periodKey = String(allocation?.period_key || '').trim()
    const allocatedAmount = Number(allocation?.amount)
    if (!periodKey) throw new Error('Every allocation needs a period')
    if (seen.has(periodKey)) throw new Error(`Duplicate allocation period: ${periodKey}`)
    if (!Number.isInteger(allocatedAmount) || allocatedAmount <= 0) {
      throw new Error('Allocation amounts must be positive whole numbers')
    }
    if (!outstandingByPeriod.has(periodKey)) throw new Error(`Unknown contribution period: ${periodKey}`)
    if (allocatedAmount > outstandingByPeriod.get(periodKey)) {
      throw new Error(`Allocation exceeds outstanding amount for ${periodKey}`)
    }
    seen.add(periodKey)
    return { period_key: periodKey, amount: allocatedAmount }
  })

  const total = clean.reduce((sum, allocation) => sum + allocation.amount, 0)
  if (total !== amount) throw new Error('Allocations must equal the payment amount')
  return clean
}
