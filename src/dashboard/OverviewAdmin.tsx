import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, type OverviewData } from '../api'
import { formatDateBn, formatMonthBn, formatTk, toBn } from '../i18n'
import { C, F } from '../theme'
import { card, primaryBtn } from './ui'
import { downloadBlob } from './csv'
import { EmptyState, ErrorPanel, Money, SectionHeading, StatusChip, inputStyle } from './accountingUi'
import { useAuth } from '../auth/AuthContext'

const currentMonth = () => new Date().toISOString().slice(0, 7)

export function OverviewAdmin({ onOpenTransactions, onOpenFamilies }: { onOpenTransactions?: () => void; onOpenFamilies?: () => void }) {
  const { user } = useAuth()
  const [month, setMonth] = useState(currentMonth)
  const [data, setData] = useState<OverviewData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [backingUp, setBackingUp] = useState(false)
  const [loanDraft, setLoanDraft] = useState('0')
  const [savingSettings, setSavingSettings] = useState(false)
  const requestSequence = useRef(0)

  const load = useCallback(async () => {
    const sequence = ++requestSequence.current
    setLoading(true)
    setError('')
    setData(null)
    try {
      const next = await api.getOverview(month)
      if (sequence !== requestSequence.current) return
      setData(next)
      setLoanDraft(String(next.loanDue || 0))
    } catch (err) {
      if (sequence !== requestSequence.current) return
      setError(err instanceof ApiError ? err.message : 'ড্যাশবোর্ডের তথ্য লোড করা যায়নি।')
    } finally {
      if (sequence === requestSequence.current) setLoading(false)
    }
  }, [month])

  useEffect(() => {
    load()
  }, [load])

  async function downloadBackup() {
    setBackingUp(true)
    try {
      const blob = await api.downloadBackup()
      downloadBlob(`annur-portable-export-${new Date().toISOString().slice(0, 10)}.json`, blob)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'ব্যাকআপ ডাউনলোড করা যায়নি।')
    } finally {
      setBackingUp(false)
    }
  }

  async function saveLoanDue() {
    const value = Number(loanDraft)
    if (!Number.isInteger(value) || value < 0) {
      setError('বকেয়া ঋণের সঠিক পরিমাণ দিন।')
      return
    }
    setSavingSettings(true)
    setError('')
    try {
      await api.updateFinanceSettings(value)
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'ঋণের পরিমাণ সংরক্ষণ করা যায়নি।')
    } finally {
      setSavingSettings(false)
    }
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'end', justifyContent: 'space-between', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ margin: 0, color: C.green, fontFamily: F.ui, fontSize: 21 }}>হিসাবের সারসংক্ষেপ</h1>
          <div style={{ marginTop: 3, color: C.muted, fontSize: 12 }}>মাসভিত্তিক নগদ আয়-ব্যয় এবং আলাদা পারিবারিক চাঁদার হিসাব</div>
        </div>
        <div style={{ display: 'flex', gap: 9, alignItems: 'end', flexWrap: 'wrap' }}>
          <label style={{ color: C.muted, fontSize: 11, fontWeight: 700 }}>
            মাস
            <input aria-label="সারসংক্ষেপের মাস" type="month" value={month} onChange={(event) => setMonth(event.target.value)} style={{ ...inputStyle, display: 'block', marginTop: 4, width: 170 }} />
          </label>
          {onOpenTransactions && <button type="button" onClick={onOpenTransactions} style={primaryBtn}>+ আয়/ব্যয়</button>}
          {onOpenFamilies && <button type="button" onClick={onOpenFamilies} style={primaryBtn}>পরিবারের পেমেন্ট</button>}
          {user?.role === 'admin' && (
            <button type="button" onClick={downloadBackup} disabled={backingUp} style={{ ...primaryBtn, opacity: backingUp ? 0.65 : 1 }}>
              {backingUp ? 'তৈরি হচ্ছে…' : 'ব্যাকআপ নিন'}
            </button>
          )}
        </div>
      </div>

      {error && <ErrorPanel message={error} retry={load} />}
      {loading ? (
        <div aria-live="polite" style={{ padding: 38, textAlign: 'center', color: C.muted }}>তথ্য লোড হচ্ছে…</div>
      ) : data ? (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(165px,1fr))', gap: 11, margin: error ? '14px 0 20px' : '0 0 20px' }}>
            <Kpi label="বর্তমান ব্যালেন্স" value={`${data.currentBalance < 0 ? '− ' : ''}${formatTk(data.currentBalance)}`} tone={data.currentBalance >= 0 ? C.green : C.danger} />
            <Kpi label={`${formatMonthBn(month)} মোট নগদ আয়`} value={formatTk(data.monthIncome)} tone={C.green} />
            <Kpi label={`${formatMonthBn(month)} ব্যয়`} value={formatTk(data.monthExpense)} tone={C.danger} />
            <Kpi label={`${formatMonthBn(month)} পারিবারিক চাঁদা নগদ`} value={formatTk(data.monthFamilyContributions)} tone={C.green} />
            <Kpi label={`${formatMonthBn(month)} অন্যান্য আয়`} value={formatTk(data.monthOtherIncome)} tone={C.green} />
            <Kpi label="সক্রিয় পরিবার" value={`${toBn(data.activeFamilies)} টি`} />
            <Kpi label={`${formatMonthBn(month)} প্রত্যাশিত পারিবারিক চাঁদা`} value={formatTk(data.expected)} />
            <Kpi label="নির্ধারিত সময়ের জন্য আদায়" value={formatTk(data.collected)} tone={C.green} />
            <Kpi label="বকেয়া" value={formatTk(data.outstanding)} tone={data.outstanding > 0 ? C.danger : C.green} />
            <Kpi label="আদায়ের হার" value={`${toBn(Math.round(data.collectionRate))}%`} tone={data.collectionRate >= 80 ? C.green : C.goldInk} />
            <Kpi label="বকেয়া ঋণ" value={formatTk(data.loanDue || 0)} tone={(data.loanDue || 0) > 0 ? C.goldInk : C.green} />
          </div>

          {user?.role === 'admin' && (
            <section style={{ ...card, padding: 14, marginBottom: 16 }}>
              <SectionHeading title="আর্থিক সেটিংস" />
              <div style={{ display: 'flex', alignItems: 'end', gap: 9, flexWrap: 'wrap' }}>
                <label style={{ color: C.muted, fontSize: 11, fontWeight: 700 }}>
                  বকেয়া ঋণ (৳)
                  <input aria-label="বকেয়া ঋণ" type="number" min={0} value={loanDraft} onChange={(event) => setLoanDraft(event.target.value)} style={{ ...inputStyle, display: 'block', marginTop: 4, width: 180 }} />
                </label>
                <button type="button" onClick={saveLoanDue} disabled={savingSettings} style={primaryBtn}>
                  {savingSettings ? 'সংরক্ষণ হচ্ছে…' : 'সংরক্ষণ'}
                </button>
              </div>
            </section>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,360px),1fr))', gap: 16 }}>
            <section style={{ ...card, padding: 16 }}>
              <SectionHeading title="সাম্প্রতিক লেনদেন" />
              {data.recentTransactions.length === 0 ? <EmptyState>কোনো লেনদেন নেই।</EmptyState> : data.recentTransactions.map((txn) => (
                <div key={txn.id} style={rowStyle}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ color: C.ink, fontSize: 13, fontWeight: 700 }}>{txn.desc}</div>
                    <div style={{ color: C.muted, fontSize: 10.5 }}>{formatDateBn(txn.date)} · {txn.category}</div>
                  </div>
                  <Money value={txn.amount} color={txn.type === 'in' ? C.green : C.danger} />
                </div>
              ))}
            </section>

            <section style={{ ...card, padding: 16 }}>
              <SectionHeading title="বকেয়া পরিবার" />
              {data.overdueFamilies.length === 0 ? <EmptyState>এই মাসে কোনো পরিবার বকেয়া নেই।</EmptyState> : data.overdueFamilies.map((family) => (
                <div key={family.id} style={rowStyle}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ color: C.ink, fontSize: 13, fontWeight: 700 }}>{family.name}</div>
                    <div style={{ color: C.muted, fontSize: 10.5 }}>{family.code} · {family.phone || 'ফোন নেই'}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <Money value={family.outstanding || 0} color={C.danger} />
                    <div><StatusChip status="overdue" /></div>
                  </div>
                </div>
              ))}
            </section>
          </div>
        </>
      ) : null}
    </div>
  )
}

function Kpi({ label, value, tone = C.ink }: { label: string; value: string; tone?: string }) {
  return (
    <div style={{ ...card, padding: '14px 15px', minHeight: 86 }}>
      <div style={{ color: C.muted, fontSize: 11.5, fontWeight: 700 }}>{label}</div>
      <div style={{ marginTop: 8, color: tone, fontSize: 20, fontWeight: 800, lineHeight: 1.1 }}>{value}</div>
    </div>
  )
}

const rowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '10px 2px',
  borderBottom: '1px solid rgba(15,92,74,.08)',
}
