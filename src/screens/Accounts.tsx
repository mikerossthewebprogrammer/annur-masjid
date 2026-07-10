import { useEffect, useMemo, useState } from 'react'
import { C, F } from '../theme'
import { T, formatTk, formatDateBn } from '../i18n'
import { availableMonths, type Txn } from '../data/transactions'
import { applyFilter, totalsOf } from '../data/filterTxns'
import { TxnFilters, type FilterState } from '../components/TxnFilters'
import { api, type FinanceSummary } from '../api'

const initialFilter: FilterState = {
  type: 'all',
  source: 'all',
  rangeMode: 'all',
  month: '',
  date: '',
  from: '',
  to: '',
  search: '',
}

export function Accounts() {
  const [transactions, setTransactions] = useState<Txn[]>([])
  const [filter, setFilter] = useState<FilterState>(initialFilter)
  const [finance, setFinance] = useState<FinanceSummary | null>(null)
  const [loadError, setLoadError] = useState(false)

  // Load the shared ledger from the API.
  useEffect(() => {
    Promise.all([api.listTransactions(), api.getFinanceSummary()])
      .then(([ledger, summary]) => {
        setTransactions(ledger.transactions)
        setFinance(summary)
        const m = availableMonths(ledger.transactions)
        if (m[0]) setFilter((f) => (f.month ? f : { ...f, month: m[0] }))
      })
      .catch(() => setLoadError(true))
  }, [])

  const months = useMemo(() => availableMonths(transactions), [transactions])
  const latestMonth = months[0]

  const filtered = useMemo(() => applyFilter(transactions, filter), [transactions, filter])
  const totals = useMemo(() => totalsOf(filtered), [filtered])

  const monthStats = finance
    ? { in: finance.monthIncome, out: finance.monthExpense }
    : totalsOf(transactions.filter((t) => t.date.slice(0, 7) === latestMonth))
  const currentBalance = finance?.currentBalance ?? totalsOf(transactions).net
  const publicDonations = useMemo(() => transactions.filter((t) => t.type === 'in').slice(0, 8), [transactions])

  const patch = (p: Partial<FilterState>) => setFilter((f) => ({ ...f, ...p }))

  return (
    <div style={{ animation: 'fadeUp .25s ease' }}>
      <div className="screen-pad">
        <div style={{ textAlign: 'center', marginBottom: 16 }}>
          <div style={{ fontFamily: F.arabicHead, color: C.goldInk, fontSize: 17 }}>{T.accountsAr}</div>
          <div style={{ fontFamily: F.ui, fontSize: 23, fontWeight: 700, color: C.green }}>{T.accounts}</div>
          <div style={{ fontSize: 11, color: C.muted }}>
            {finance?.latestTransactionDate ? T.accountsUpdatedOn(finance.latestTransactionDate) : T.accountsUpdated}
          </div>
        </div>

        {loadError && (
          <div style={{ marginBottom: 14, padding: 12, borderRadius: 10, background: 'rgba(164,68,46,.1)', color: C.danger, textAlign: 'center' }}>
            {T.loadError}
          </div>
        )}

        {/* Balance hero + stat trio */}
        <div className="balance-row">
          <div
            style={{
              flex: 1,
              background: 'linear-gradient(150deg,#0f5c4a,#0a4034)',
              color: C.cream,
              border: `1px solid ${C.gold}`,
              borderRadius: 16,
              padding: '22px 18px',
              textAlign: 'center',
              boxShadow: '0 10px 26px rgba(15,92,74,.22)',
              backgroundImage:
                'linear-gradient(150deg,#0f5c4a,#0a4034),linear-gradient(45deg,rgba(201,162,39,.09) 25%,transparent 25%,transparent 75%,rgba(201,162,39,.09) 75%)',
              backgroundSize: 'auto,20px 20px',
            }}
          >
            <div style={{ fontSize: 11, letterSpacing: '1px', color: C.goldSoft }}>{T.currentBalance}</div>
            <div style={{ fontFamily: F.ui, fontSize: 38, fontWeight: 700, marginTop: 4 }}>{currentBalance < 0 ? '− ' : ''}{formatTk(currentBalance)}</div>
            <div style={{ fontSize: 11, color: 'rgba(246,240,226,.7)', marginTop: 2 }}>{T.balanceNote}</div>
          </div>

          <div className="stat-trio">
            <StatCard label={T.donations} value={formatTk(monthStats.in)} sub={T.thisMonth} color={C.green} />
            <StatCard label={T.expenses} value={formatTk(monthStats.out)} sub={T.thisMonth} color={C.danger} />
            <StatCard label={T.loanDue} value={formatTk(finance?.loanDue || 0)} sub={T.forConstruction} color="#8a6a12" />
          </div>
        </div>

        <div className="accounts-grid" style={{ marginTop: 22 }}>
          {/* LEFT: filters + transaction list */}
          <div>
            <TxnFilters value={filter} onChange={patch} months={months} onReset={() => setFilter({ ...initialFilter, month: latestMonth || '' })} />

            {/* Filtered totals summary */}
            <div style={{ display: 'flex', gap: 9, margin: '12px 0' }}>
              <SummaryPill label={T.totalIn} value={formatTk(totals.in)} color={C.green} />
              <SummaryPill label={T.totalOut} value={formatTk(totals.out)} color={C.danger} />
              <SummaryPill
                label={T.net}
                value={(totals.net < 0 ? '− ' : '') + formatTk(totals.net)}
                color={totals.net >= 0 ? C.green : C.danger}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', margin: '4px 2px 10px' }}>
              <div style={{ fontFamily: F.ui, fontSize: 18, fontWeight: 700, color: C.green }}>{T.transactionHistory}</div>
              <span style={{ fontSize: 11, color: C.muted }}>{T.showingCount(filtered.length, transactions.length)}</span>
            </div>

            <div
              style={{
                background: C.card,
                border: '1px solid rgba(184,145,46,.28)',
                borderRadius: 14,
                overflow: 'hidden',
                boxShadow: '0 6px 18px rgba(15,92,74,.06)',
              }}
            >
              {filtered.length === 0 ? (
                <div style={{ padding: '28px 16px', textAlign: 'center', color: C.muted, fontSize: 13 }}>{T.noResults}</div>
              ) : (
                filtered.map((t) => {
                  const fg = t.type === 'in' ? C.green : C.danger
                  return (
                    <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '12px 14px', borderBottom: '1px solid rgba(15,92,74,.08)' }}>
                      <span
                        style={{
                          flex: 'none',
                          width: 32,
                          height: 32,
                          borderRadius: 9,
                          background: t.type === 'in' ? 'rgba(15,92,74,.12)' : 'rgba(164,68,46,.12)',
                          color: fg,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 800,
                          fontSize: 16,
                        }}
                      >
                        {t.type === 'in' ? '+' : '−'}
                      </span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 700, color: C.ink, lineHeight: 1.2 }}>{t.desc}</div>
                        <div style={{ fontSize: 11, color: C.muted2 }}>
                          {formatDateBn(t.date)} · {t.by}
                        </div>
                      </div>
                      <div style={{ fontWeight: 800, fontSize: 13.5, color: fg }}>
                        {formatTk(t.amount, { signed: true, sign: t.type })}
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>

          {/* RIGHT: donors */}
          <div>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', margin: '22px 2px 10px' }}>
              <div style={{ fontFamily: F.ui, fontSize: 18, fontWeight: 700, color: C.green }}>{T.whoDonated}</div>
              <span style={{ fontFamily: F.arabicHead, color: C.goldInk, fontSize: 16 }}>{T.donorsAr}</span>
            </div>
            <div
              style={{
                background: C.card,
                border: '1px solid rgba(184,145,46,.28)',
                borderRadius: 14,
                overflow: 'hidden',
                boxShadow: '0 6px 18px rgba(15,92,74,.06)',
              }}
            >
              {publicDonations.length === 0 ? (
                <div style={{ padding: 24, textAlign: 'center', color: C.muted }}>{T.noResults}</div>
              ) : publicDonations.map((d) => (
                <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '12px 14px', borderBottom: '1px solid rgba(15,92,74,.08)' }}>
                  <span
                    style={{
                      flex: 'none',
                      width: 32,
                      height: 32,
                      borderRadius: '50%',
                      background: 'rgba(15,92,74,.09)',
                      color: C.green,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 800,
                      fontSize: 15,
                    }}
                  >
                    {d.by.charAt(0)}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: C.ink }}>{d.by}</div>
                    <div style={{ fontSize: 11, color: C.muted2 }}>{d.desc}</div>
                  </div>
                  <div style={{ fontWeight: 800, fontSize: 13.5, color: C.green }}>{formatTk(d.amount)}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <p style={{ fontSize: 11, lineHeight: 1.6, color: C.muted, textAlign: 'center', margin: '18px auto 0', maxWidth: 560 }}>
          {T.accountsFooter}
        </p>
      </div>
    </div>
  )
}

function StatCard({ label, value, sub, color }: { label: string; value: string; sub: string; color: string }) {
  return (
    <div style={{ background: C.card, border: '1px solid rgba(184,145,46,.28)', borderRadius: 12, padding: '14px 8px', textAlign: 'center' }}>
      <div style={{ fontSize: 9.5, letterSpacing: '.3px', color: C.muted }}>{label}</div>
      <div style={{ fontWeight: 800, fontSize: 16, color, marginTop: 3 }}>{value}</div>
      <div style={{ fontSize: 9.5, color: C.muted2 }}>{sub}</div>
    </div>
  )
}

function SummaryPill({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div style={{ flex: 1, background: C.card, border: '1px solid rgba(184,145,46,.28)', borderRadius: 11, padding: '10px 8px', textAlign: 'center' }}>
      <div style={{ fontSize: 9.5, letterSpacing: '.3px', color: C.muted }}>{label}</div>
      <div style={{ fontWeight: 800, fontSize: 14.5, color, marginTop: 2 }}>{value}</div>
    </div>
  )
}
