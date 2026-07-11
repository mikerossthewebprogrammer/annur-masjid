import { useEffect, useState, type FormEvent } from 'react'
import { api, ApiError } from '../api'
import { C, F } from '../theme'

export function StepUpDialog() {
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [recovery, setRecovery] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const show = () => setOpen(true)
    window.addEventListener('annur:step-up-required', show)
    return () => window.removeEventListener('annur:step-up-required', show)
  }, [])

  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      await api.stepUp(password, recovery ? { recoveryCode: code } : { code })
      setOpen(false); setPassword(''); setCode('')
    } catch (cause) { setError(cause instanceof ApiError ? cause.message : 'পরিচয় যাচাই হয়নি') }
    finally { setBusy(false) }
  }

  if (!open) return null
  return <div style={overlay} role="dialog" aria-modal="true" aria-labelledby="step-up-title">
    <form onSubmit={submit} style={card}>
      <h2 id="step-up-title" style={{ fontFamily: F.ui, color: C.green, fontSize: 19 }}>নিরাপত্তার জন্য আবার যাচাই করুন</h2>
      <p style={{ color: C.muted, fontSize: 13 }}>এই সংবেদনশীল কাজটি আবার চেষ্টা করার আগে password ও MFA code দিন।</p>
      <input className="filter-input" type="password" placeholder="Password" value={password} onChange={(event) => setPassword(event.target.value)} autoFocus style={{ marginBottom: 10 }} />
      <input className="filter-input" placeholder={recovery ? 'Recovery code' : '৬ সংখ্যার code'} value={code} onChange={(event) => setCode(event.target.value)} autoComplete="one-time-code" style={{ marginBottom: 10 }} />
      {error && <div style={{ color: C.danger, fontSize: 12, marginBottom: 10 }}>{error}</div>}
      <button type="submit" disabled={busy || !password || !code} style={primary}>{busy ? 'যাচাই হচ্ছে…' : 'যাচাই করুন'}</button>
      <button type="button" onClick={() => { setRecovery(!recovery); setCode('') }} style={link}>{recovery ? 'Authenticator code ব্যবহার করুন' : 'Recovery code ব্যবহার করুন'}</button>
      <button type="button" onClick={() => setOpen(false)} style={link}>বন্ধ করুন</button>
    </form>
  </div>
}

const overlay: React.CSSProperties = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', display: 'grid', placeItems: 'center', padding: 20, zIndex: 1000 }
const card: React.CSSProperties = { width: '100%', maxWidth: 390, background: C.cream, border: `1px solid ${C.gold}`, borderRadius: 16, padding: 24, boxShadow: '0 20px 50px rgba(0,0,0,.4)' }
const primary: React.CSSProperties = { width: '100%', border: 0, borderRadius: 9, background: C.green, color: C.cream, padding: 11, fontWeight: 800 }
const link: React.CSSProperties = { width: '100%', border: 0, background: 'transparent', color: C.green, marginTop: 9, cursor: 'pointer' }
