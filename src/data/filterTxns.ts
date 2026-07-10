import { isFamilyContributionTxn, type Txn } from './transactions'
import type { FilterState } from '../components/TxnFilters'

/**
 * Pure predicate: does one transaction pass the active filter?
 * Date comparisons use ISO 'YYYY-MM-DD' strings, which sort lexicographically
 * the same as chronologically — so plain `>=` / `<=` are correct and cheap.
 * Range bounds are INCLUSIVE. An empty custom bound means "unbounded on that side".
 */
export function matchesFilter(t: Txn, f: FilterState): boolean {
  // Type
  if (f.type !== 'all' && t.type !== f.type) return false

  const isFamilyContribution = isFamilyContributionTxn(t)
  if (f.source === 'family' && !isFamilyContribution) return false
  if (f.source === 'general' && isFamilyContribution) return false

  // Range
  if (f.rangeMode === 'month' && f.month) {
    if (t.date.slice(0, 7) !== f.month) return false
  } else if (f.rangeMode === 'date' && f.date) {
    if (t.date !== f.date) return false
  } else if (f.rangeMode === 'custom') {
    if (f.from && t.date < f.from) return false
    if (f.to && t.date > f.to) return false
  }

  // Search — matches description, source/donor, or category (case-insensitive).
  if (f.search.trim()) {
    const q = f.search.trim().toLowerCase()
    const hay = `${t.desc} ${t.by} ${t.category}`.toLowerCase()
    if (!hay.includes(q)) return false
  }

  return true
}

export interface Totals {
  in: number
  out: number
  net: number
  count: number
}

/** Sum income / expense over an already-filtered list. */
export function totalsOf(list: Txn[]): Totals {
  let inSum = 0
  let outSum = 0
  for (const t of list) {
    if (t.type === 'in') inSum += t.amount
    else outSum += t.amount
  }
  return { in: inSum, out: outSum, net: inSum - outSum, count: list.length }
}

/** Apply filter + sort newest-first. */
export function applyFilter(all: Txn[], f: FilterState): Txn[] {
  return all.filter((t) => matchesFilter(t, f)).sort((a, b) => (a.date < b.date ? 1 : -1))
}
