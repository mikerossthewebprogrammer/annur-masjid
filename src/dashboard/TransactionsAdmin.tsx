import { useEffect, useState } from 'react'
import { C, F } from '../theme'
import { T, formatTk, formatDateBn } from '../i18n'
import { api, ApiError } from '../api'
import type { Txn, TxnType } from '../data/transactions'
import { card, fieldLabel, primaryBtn, subtleBtn } from './ui'

type Draft = Omit<Txn, 'id'>

const emptyDraft = (): Draft => ({
  date: new Date().toISOString().slice(0, 10),
  type: 'in',
  category: '',
  desc: '',
  by: '',
  amount: 0,
})

const CATEGORIES = ['জুমার সংগ্রহ', 'সাধারণ অনুদান', 'নির্মাণ তহবিল', 'সদকা', 'রমজান কার্যক্রম', 'বিকাশ অনুদান', 'ইউটিলিটি', 'সম্মানী', 'রক্ষণাবেক্ষণ', 'নির্মাণ সামগ্রী']

export function TransactionsAdmin() {
  const [list, setList] = useState<Txn[]>([])
  const [loading, setLoading] = useState(true)
  const [editingId, setEditingId] = useState<string | null>(null) // null = not open, '' = new
  const [draft, setDraft] = useState<Draft>(emptyDraft())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function load() {
    setLoading(true)
    try {
      const r = await api.listTransactions()
      setList(r.transactions)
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
    setDraft({ date: t.date, type: t.type, category: t.category, desc: t.desc, by: t.by, amount: t.amount })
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
    if (!confirm(T.confirmDelete)) return
    await api.deleteTransaction(id)
    await load()
  }

  const patch = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }))
  const formOpen = editingId !== null

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
        <div style={{ fontFamily: F.ui, fontSize: 20, fontWeight: 700, color: C.green }}>{T.tabTransactions}</div>
        {!formOpen && (
          <button onClick={openNew} style={primaryBtn}>
            + {T.addTransaction}
          </button>
        )}
      </div>

      {formOpen && (
        <div style={{ ...card, padding: 18, marginBottom: 18 }}>
          <div style={{ fontFamily: F.ui, fontWeight: 700, color: C.green, marginBottom: 14 }}>
            {editingId ? T.editTransaction : T.addTransaction}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 12 }}>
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

      <div style={{ ...card, overflow: 'hidden' }}>
        {loading ? (
          <div style={{ padding: 24, textAlign: 'center', color: C.muted }}>…</div>
        ) : list.length === 0 ? (
          <div style={{ padding: 24, textAlign: 'center', color: C.muted }}>{T.noResults}</div>
        ) : (
          list.map((t) => {
            const fg = t.type === 'in' ? C.green : C.danger
            return (
              <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 14px', borderBottom: '1px solid rgba(15,92,74,.08)' }}>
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
                  </div>
                </div>
                <div style={{ fontWeight: 800, fontSize: 13.5, color: fg, whiteSpace: 'nowrap' }}>
                  {formatTk(t.amount, { signed: true, sign: t.type })}
                </div>
                <button onClick={() => openEdit(t)} style={rowBtn}>
                  {T.edit}
                </button>
                <button onClick={() => remove(t.id)} style={{ ...rowBtn, color: C.danger }}>
                  {T.del}
                </button>
              </div>
            )
          })
        )}
      </div>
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
