import { useState } from 'react'
import { C, F } from '../theme'
import { T } from '../i18n'
import { api, ApiError } from '../api'
import { fieldLabel, primaryBtn, subtleBtn } from './ui'

export function ChangePassword({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  async function save() {
    setError('')
    setBusy(true)
    try {
      await api.changePassword(current, next)
      setMsg(T.saved)
      setTimeout(onClose, 1000)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'পরিবর্তন ব্যর্থ')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 80, background: 'rgba(10,64,52,.55)', backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}
    >
      <div onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: 360, background: C.cream, borderRadius: 16, border: `1px solid ${C.gold}`, padding: 22 }}>
        <div style={{ fontFamily: F.ui, fontWeight: 700, fontSize: 17, color: C.green, marginBottom: 16 }}>{T.changePassword}</div>

        <label style={fieldLabel}>{T.currentPassword}</label>
        <input className="filter-input" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} style={{ marginBottom: 12 }} />

        <label style={fieldLabel}>{T.newPassword}</label>
        <input className="filter-input" type="password" value={next} onChange={(e) => setNext(e.target.value)} style={{ marginBottom: 12 }} />

        {error && <div style={{ background: 'rgba(164,68,46,.1)', color: C.danger, borderRadius: 9, padding: '9px 12px', fontSize: 12.5, marginBottom: 12 }}>{error}</div>}
        {msg && <div style={{ color: C.green, fontSize: 13, fontWeight: 700, marginBottom: 12 }}>{msg}</div>}

        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={save} disabled={busy} style={{ ...primaryBtn, opacity: busy ? 0.7 : 1 }}>
            {busy ? T.saving : T.save}
          </button>
          <button onClick={onClose} style={subtleBtn}>
            {T.cancel}
          </button>
        </div>
      </div>
    </div>
  )
}
