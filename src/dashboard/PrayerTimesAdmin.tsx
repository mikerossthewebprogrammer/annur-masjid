import { useEffect, useState } from 'react'
import { C, F } from '../theme'
import { T } from '../i18n'
import { api, ApiError, type PrayerTimes } from '../api'
import { card, fieldLabel, primaryBtn } from './ui'

export function PrayerTimesAdmin() {
  const [data, setData] = useState<PrayerTimes | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    api.getPrayerTimes().then(setData)
  }, [])

  if (!data) return <div style={{ color: C.muted }}>…</div>

  function patchPrayer(i: number, field: 'period' | 'time' | 'note', value: string) {
    setData((d) => {
      if (!d) return d
      const prayers = d.prayers.map((p, idx) => (idx === i ? { ...p, [field]: value } : p))
      return { ...d, prayers }
    })
  }

  async function save() {
    if (!data) return
    setBusy(true)
    setError('')
    setMsg('')
    try {
      const saved = await api.updatePrayerTimes(data)
      setData(saved)
      setMsg(T.saved)
      setTimeout(() => setMsg(''), 2000)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'সংরক্ষণ ব্যর্থ')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div style={{ fontFamily: F.ui, fontSize: 20, fontWeight: 700, color: C.green, marginBottom: 4 }}>{T.tabPrayer}</div>
      <div style={{ fontSize: 12.5, color: C.muted, marginBottom: 16 }}>{T.prayerAdminNote}</div>

      <div style={{ ...card, overflow: 'hidden', marginBottom: 16 }}>
        {data.prayers.map((p, i) => (
          <div key={i} className="admin-prayer-row" style={{ display: 'flex', gap: 12, padding: '14px 16px', borderBottom: '1px solid rgba(15,92,74,.08)', alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div className="admin-prayer-row__name" style={{ flex: 'none', width: 90 }}>
              <div style={{ fontWeight: 700, color: C.ink }}>{p.name}</div>
              <div style={{ fontFamily: F.arabic, color: C.goldInk, fontSize: 14 }}>{p.ar}</div>
            </div>
            <div style={{ width: 90 }}>
              <label style={fieldLabel}>{T.fieldPeriod}</label>
              <input className="filter-input" value={p.period} onChange={(e) => patchPrayer(i, 'period', e.target.value)} />
            </div>
            <div style={{ width: 90 }}>
              <label style={fieldLabel}>{T.fieldTime}</label>
              <input className="filter-input" value={p.time} onChange={(e) => patchPrayer(i, 'time', e.target.value)} />
            </div>
            <div className="admin-prayer-row__note" style={{ flex: 1, minWidth: 140 }}>
              <label style={fieldLabel}>{T.fieldNote}</label>
              <input className="filter-input" value={p.note} onChange={(e) => patchPrayer(i, 'note', e.target.value)} />
            </div>
          </div>
        ))}
      </div>

      <div style={{ ...card, padding: 16, marginBottom: 16, maxWidth: 320 }}>
        <label style={fieldLabel}>{T.jumuahTime}</label>
        <input className="filter-input" value={data.jumuah} onChange={(e) => setData({ ...data, jumuah: e.target.value })} />
      </div>

      {error && <div style={{ background: 'rgba(164,68,46,.1)', color: C.danger, borderRadius: 9, padding: '9px 12px', fontSize: 12.5, marginBottom: 12 }}>{error}</div>}

      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <button onClick={save} disabled={busy} style={{ ...primaryBtn, opacity: busy ? 0.7 : 1 }}>
          {busy ? T.saving : T.save}
        </button>
        {msg && <span style={{ color: C.green, fontSize: 13, fontWeight: 700 }}>{msg}</span>}
      </div>

      <p style={{ fontSize: 11.5, color: C.muted, marginTop: 12 }}>
        সময় ইংরেজি সংখ্যায় লিখুন (যেমন 4:42) — হোম পেজে স্বয়ংক্রিয়ভাবে বাংলা সংখ্যায় দেখানো হবে।
      </p>
    </div>
  )
}
