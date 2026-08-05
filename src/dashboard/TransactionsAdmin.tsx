import { useEffect, useMemo, useState } from 'react'
import { C, F } from '../theme'
import { T, formatTk, formatDateBn } from '../i18n'
import { api, ApiError } from '../api'
import { availableMonths, isFamilyContributionTxn, type Txn, type TxnType } from '../data/transactions'
import { applyFilter, totalsOf } from '../data/filterTxns'
import { TxnFilters, type FilterState } from '../components/TxnFilters'
import { useAuth } from '../auth/AuthContext'
import { downloadText, makeCsv } from './csv'
import { card, fieldLabel, primaryBtn, subtleBtn } from './ui'

type Draft = Omit<Txn, 'id'>

const emptyDraft = (): Draft => ({
  date: new Date().toISOString().slice(0, 10),
  type: 'in',
  category: '',
  desc: '',
  by: '',
  amount: 0,
  visibility: 'public',
})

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

const CATEGORIES = ['জুমার সংগ্রহ', 'সাধারণ অনুদান', 'নির্মাণ তহবিল', 'সদকা', 'রমজান কার্যক্রম', 'বিকাশ অনুদান', 'ইউটিলিটি', 'সম্মানী', 'রক্ষণাবেক্ষণ', 'নির্মাণ সামগ্রী']

export function TransactionsAdmin() {
  const { user } = useAuth()
  const [list, setList] = useState<Txn[]>([])
  const [loading, setLoading] = useState(true)
  const [editingId, setEditingId] = useState<string | null>(null) // null = not open, '' = new
  const [draft, setDraft] = useState<Draft>(emptyDraft())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [filter, setFilter] = useState<FilterState>(initialFilter)
  const [visibleCount, setVisibleCount] = useState(50)

  async function load() {
    setLoading(true)
    setLoadError('')
    try {
      const r = await api.listAdminTransactions()
      setList(r.transactions)
      const months = availableMonths(r.transactions)
      setFilter((current) => ({ ...current, month: current.month || months[0] || '' }))
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : T.loadError)
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    load()
  }, [])

  function openNew() {
    setDraft(emptyDraft())
    setEditingId('')
    setError('')
  }
  function openEdit(t: Txn) {
    setDraft({
      date: t.date,
      type: t.type,
      category: t.category,
      desc: t.desc,
      by: t.by,
      amount: t.amount,
      visibility: t.visibility || 'public',
      sourceType: t.sourceType,
      familyId: t.familyId,
      paymentId: t.paymentId,
    })
    setEditingId(t.id)
    setError('')
  }
  function close() {
    setEditingId(null)
    setError('')
  }

  async function save() {
    setError('')
    setBusy(true)
    try {
      if (editingId) await api.updateTransaction(editingId, draft)
      else await api.createTransaction(draft)
      await load()
      close()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'সংরক্ষণ ব্যর্থ')
    } finally {
      setBusy(false)
    }
  }

  async function remove(id: string) {
    if (!confirm(T.confirmVoid)) return
    await api.deleteTransaction(id)
    await load()
  }

  const patch = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }))
  const formOpen = editingId !== null
  const months = useMemo(() => availableMonths(list), [list])
  const filtered = useMemo(() => applyFilter(list, filter), [list, filter])
  const totals = useMemo(() => totalsOf(filtered), [filtered])
  const shown = filtered.slice(0, visibleCount)

  function exportCsv() {
    const rows = [
      ['date', 'type', 'category', 'description', 'party', 'amount', 'visibility', 'sourceType', 'familyId', 'paymentId'],
      ...filtered.map((t) => [
        t.date, t.type, t.category, t.desc, t.by, t.amount, t.visibility || 'public',
        t.sourceType || 'manual', t.familyId || '', t.paymentId || '',
      ]),
    ]
    downloadText(`masjid-ledger-${new Date().toISOString().slice(0, 10)}.csv`, makeCsv(rows))
  }

  return (
    <div>
      <div className="admin-page-head">
        <div style={{ fontFamily: F.ui, fontSize: 20, fontWeight: 700, color: C.green }}>{T.tabTransactions}</div>
        <div className="admin-action-group">
          <button onClick={exportCsv} style={subtleBtn} disabled={filtered.length === 0}>
            CSV ডাউনলোড
          </button>
          {!formOpen && (
            <button onClick={openNew} style={primaryBtn}>
              + {T.addTransaction}
            </button>
          )}
        </div>
      </div>

      {formOpen && (
        <div style={{ ...card, padding: 18, marginBottom: 18 }}>
          <div style={{ fontFamily: F.ui, fontWeight: 700, color: C.green, marginBottom: 14 }}>
            {editingId ? T.editTransaction : T.addTransaction}
          </div>

          <div className="admin-form-grid">
            <div>
              <label style={fieldLabel}>{T.fieldDate}</label>
              <input className="filter-input" type="date" value={draft.date} onChange={(e) => patch({ date: e.target.value })} />
            </div>
            <div>
              <label style={fieldLabel}>{T.fieldType}</label>
              <select className="filter-select" value={draft.type} onChange={(e) => patch({ type: e.target.value as TxnType })}>
                <option value="in">{T.typeIn}</option>
                <option value="out">{T.typeOut}</option>
              </select>
            </div>
            <div>
              <label style={fieldLabel}>{T.fieldCategory}</label>
              <input className="filter-input" list="cat-list" value={draft.category} onChange={(e) => patch({ category: e.target.value })} />
              <datalist id="cat-list">
                {CATEGORIES.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <div>
              <label style={fieldLabel}>{T.fieldAmount}</label>
              <input
                className="filter-input"
                type="number"
                min={0}
                value={draft.amount || ''}
                onChange={(e) => patch({ amount: Number(e.target.value) })}
              />
            </div>
            <div>
              <label style={fieldLabel}>{T.fieldDesc}</label>
              <input className="filter-input" value={draft.desc} onChange={(e) => patch({ desc: e.target.value })} />
            </div>
            <div>
              <label style={fieldLabel}>{T.fieldParty}</label>
              <input className="filter-input" value={draft.by} onChange={(e) => patch({ by: e.target.value })} />
            </div>
            <div>
              <label style={fieldLabel}>{T.fieldVisibility}</label>
              <select
                className="filter-select"
                value={draft.visibility || 'public'}
                onChange={(e) => patch({ visibility: e.target.value as 'public' | 'private' })}
              >
                <option value="public">{T.visibilityPublic}</option>
                <option value="private">{T.visibilityPrivate}</option>
              </select>
            </div>
          </div>

          {error && <div style={errBox}>{error}</div>}

          <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
            <button onClick={save} disabled={busy} style={{ ...primaryBtn, opacity: busy ? 0.7 : 1 }}>
              {busy ? T.saving : T.save}
            </button>
            <button onClick={close} style={subtleBtn}>
              {T.cancel}
            </button>
          </div>
        </div>
      )}

      <div style={{ marginBottom: 14 }}>
        <TxnFilters
          value={filter}
          onChange={(next) => {
            setFilter((current) => ({ ...current, ...next }))
            setVisibleCount(50)
          }}
          months={months}
          showSourceFilter
          onReset={() => setFilter({ ...initialFilter, month: months[0] || '' })}
        />
      </div>

      <div className="admin-stat-grid" style={{ marginBottom: 14 }}>
        <Summary label={T.totalIn} value={formatTk(totals.in)} color={C.green} />
        <Summary label={T.totalOut} value={formatTk(totals.out)} color={C.danger} />
        <Summary label={T.net} value={`${totals.net < 0 ? '− ' : ''}${formatTk(totals.net)}`} color={totals.net >= 0 ? C.green : C.danger} />
        <Summary label="লেনদেন" value={`${totals.count}`} color={C.goldInk} />
      </div>

      <div style={{ ...card, overflow: 'hidden' }}>
        {loading ? (
          <div style={{ padding: 24, textAlign: 'center', color: C.muted }}>…</div>
        ) : loadError ? (
          <div style={{ padding: 24, textAlign: 'center' }}>
            <div style={{ color: C.danger, marginBottom: 10 }}>{loadError || T.loadError}</div>
            <button onClick={load} style={subtleBtn}>{T.retry}</button>
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: 24, textAlign: 'center', color: C.muted }}>{T.noResults}</div>
        ) : (
          shown.map((t) => {
            const fg = t.type === 'in' ? C.green : C.danger
            const familyContribution = isFamilyContributionTxn(t)
            return (
              <div className="admin-card-row" key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 14px', borderBottom: '1px solid rgba(15,92,74,.08)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 }}>
                  <span
                    style={{
                      flex: 'none',
                      width: 30,
                      height: 30,
                      borderRadius: 8,
                      background: t.type === 'in' ? 'rgba(15,92,74,.12)' : 'rgba(164,68,46,.12)',
                      color: fg,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 800,
                    }}
                  >
                    {t.type === 'in' ? '+' : '−'}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: C.ink }}>{t.desc}</div>
                    <div style={{ fontSize: 11, color: C.muted2 }}>
                      {formatDateBn(t.date)} · {t.by} · {t.category}
                      {familyContribution ? ' · পরিবার-সংযুক্ত' : ''}
                      {t.visibility === 'private' ? ' · ব্যক্তিগত' : ''}
                    </div>
                  </div>
                </div>
                {/* Amount and actions travel together so they land on one line
                    when the row stacks on a phone. */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ fontWeight: 800, fontSize: 13.5, color: fg, whiteSpace: 'nowrap', flex: 1 }}>
                    {formatTk(t.amount, { signed: true, sign: t.type })}
                  </div>
                  {!familyContribution && (
                    <button onClick={() => openEdit(t)} style={rowBtn}>
                      {T.edit}
                    </button>
                  )}
                  {user?.role === 'admin' && !familyContribution && (
                    <button onClick={() => remove(t.id)} style={{ ...rowBtn, color: C.danger }}>
                      বাতিল
                    </button>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>
      {shown.length < filtered.length && (
        <div style={{ textAlign: 'center', marginTop: 12 }}>
          <button onClick={() => setVisibleCount((count) => count + 50)} style={subtleBtn}>
            আরও দেখুন ({filtered.length - shown.length})
          </button>
        </div>
      )}
    </div>
  )
}

function Summary({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div style={{ ...card, padding: 12, textAlign: 'center' }}>
      <div style={{ fontSize: 11, color: C.muted }}>{label}</div>
      <div style={{ fontSize: 17, fontWeight: 800, color, marginTop: 3 }}>{value}</div>
    </div>
  )
}

const errBox: React.CSSProperties = {
  background: 'rgba(164,68,46,.1)',
  color: C.danger,
  borderRadius: 9,
  padding: '9px 12px',
  fontSize: 12.5,
  marginTop: 14,
}
const rowBtn: React.CSSProperties = {
  background: 'rgba(15,92,74,.08)',
  border: 'none',
  borderRadius: 7,
  padding: '6px 10px',
  fontSize: 11.5,
  fontWeight: 700,
  color: C.green,
  cursor: 'pointer',
  fontFamily: F.ui,
  flex: 'none',
}
