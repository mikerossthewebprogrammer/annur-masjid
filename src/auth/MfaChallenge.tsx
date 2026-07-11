import { useState, type FormEvent } from 'react'
import { ApiError } from '../api'
import { C, F } from '../theme'
import { useAuth } from './AuthContext'

export function MfaChallenge({ onComplete }: { onComplete: () => void }) {
  const { completeMfa } = useAuth()
  const [value, setValue] = useState('')
  const [recovery, setRecovery] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      await completeMfa(recovery ? { recoveryCode: value } : { code: value })
      onComplete()
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'যাচাই ব্যর্থ হয়েছে')
    } finally { setBusy(false) }
  }

  return <form onSubmit={submit}>
    <h2 style={{ color: C.green, fontFamily: F.ui, fontSize: 20 }}>দুই ধাপ যাচাইকরণ</h2>
    <p style={{ color: C.muted, fontSize: 13 }}>{recovery ? 'একটি অব্যবহৃত recovery code দিন।' : 'Authenticator app-এর ৬ সংখ্যার কোড দিন।'}</p>
    <input className="filter-input" value={value} onChange={(event) => setValue(event.target.value)}
      autoFocus autoComplete="one-time-code" inputMode={recovery ? 'text' : 'numeric'} style={{ marginBottom: 12 }} />
    {error && <div style={errorStyle}>{error}</div>}
    <button type="submit" disabled={busy || !value.trim()} style={buttonStyle}>{busy ? 'যাচাই হচ্ছে…' : 'যাচাই করুন'}</button>
    <button type="button" onClick={() => { setRecovery(!recovery); setValue(''); setError('') }} style={linkStyle}>
      {recovery ? 'Authenticator code ব্যবহার করুন' : 'Recovery code ব্যবহার করুন'}
    </button>
  </form>
}

const buttonStyle: React.CSSProperties = { width: '100%', background: C.green, color: C.cream, border: 0, borderRadius: 10, padding: 12, fontWeight: 800, fontFamily: F.ui }
const linkStyle: React.CSSProperties = { width: '100%', marginTop: 12, border: 0, background: 'transparent', color: C.green, cursor: 'pointer' }
const errorStyle: React.CSSProperties = { background: 'rgba(164,68,46,.1)', color: C.danger, borderRadius: 9, padding: '9px 12px', fontSize: 12.5, marginBottom: 12 }
