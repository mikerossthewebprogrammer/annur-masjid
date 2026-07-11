import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, ApiError } from '../api'
import { C, F } from '../theme'
import { useAuth } from './AuthContext'

type Enrollment = { factorId: string; secret: string; otpauthUri: string }
type Recovery = { recoveryCodes: string[]; acknowledgementToken: string }

export function MfaEnrollment({ onComplete }: { onComplete: () => void }) {
  const { preAuth, completeEnrollment } = useAuth()
  const started = useRef(false)
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null)
  const [recovery, setRecovery] = useState<Recovery | null>(null)
  const [code, setCode] = useState('')
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!preAuth || started.current) return
    started.current = true
    api.startMfaEnrollment(preAuth.challengeToken).then(setEnrollment).catch((cause) => {
      setError(cause instanceof ApiError ? cause.message : 'MFA setup শুরু করা যায়নি')
    })
  }, [preAuth])

  async function verify(event: FormEvent) {
    event.preventDefault(); if (!preAuth || !enrollment) return
    setBusy(true); setError('')
    try { setRecovery(await api.verifyMfaEnrollment(preAuth.challengeToken, enrollment.factorId, code)) }
    catch (cause) { setError(cause instanceof ApiError ? cause.message : 'কোড যাচাই হয়নি') }
    finally { setBusy(false) }
  }

  async function acknowledge() {
    if (!enrollment || !recovery) return
    setBusy(true); setError('')
    try { await completeEnrollment(enrollment.factorId, recovery.acknowledgementToken); onComplete() }
    catch (cause) { setError(cause instanceof ApiError ? cause.message : 'Setup শেষ করা যায়নি') }
    finally { setBusy(false) }
  }

  if (recovery) return <div>
    <h2 style={heading}>Recovery code সংরক্ষণ করুন</h2>
    <p style={copy}>এগুলো শুধু একবার দেখানো হবে। Password manager বা নিরাপদ offline স্থানে রাখুন।</p>
    <div style={{ background: '#fff', border: `1px solid ${C.gold}`, borderRadius: 10, padding: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7, fontFamily: 'monospace', fontSize: 12 }}>
      {recovery.recoveryCodes.map((item) => <span key={item}>{item}</span>)}
    </div>
    <label style={{ display: 'flex', gap: 8, margin: '15px 0', fontSize: 13 }}><input type="checkbox" checked={saved} onChange={(event) => setSaved(event.target.checked)} /> আমি code-গুলো নিরাপদে সংরক্ষণ করেছি</label>
    {error && <div style={errorStyle}>{error}</div>}
    <button type="button" disabled={!saved || busy} onClick={acknowledge} style={buttonStyle}>Setup শেষ করুন</button>
  </div>

  return <form onSubmit={verify}>
    <h2 style={heading}>Authenticator app যুক্ত করুন</h2>
    <p style={copy}>Authenticator app-এ নিচের setup key লিখুন, তারপর ৬ সংখ্যার code দিন।</p>
    <div style={{ background: '#fff', borderRadius: 10, padding: 12, wordBreak: 'break-all', textAlign: 'center', fontFamily: 'monospace', marginBottom: 12 }}>{enrollment?.secret || 'লোড হচ্ছে…'}</div>
    <input className="filter-input" value={code} onChange={(event) => setCode(event.target.value)} autoComplete="one-time-code" inputMode="numeric" style={{ marginBottom: 12 }} />
    {error && <div style={errorStyle}>{error}</div>}
    <button type="submit" disabled={!enrollment || busy || code.length < 6} style={buttonStyle}>{busy ? 'যাচাই হচ্ছে…' : 'Code যাচাই করুন'}</button>
  </form>
}

const heading: React.CSSProperties = { color: C.green, fontFamily: F.ui, fontSize: 20 }
const copy: React.CSSProperties = { color: C.muted, fontSize: 13 }
const buttonStyle: React.CSSProperties = { width: '100%', background: C.green, color: C.cream, border: 0, borderRadius: 10, padding: 12, fontWeight: 800, fontFamily: F.ui }
const errorStyle: React.CSSProperties = { background: 'rgba(164,68,46,.1)', color: C.danger, borderRadius: 9, padding: '9px 12px', fontSize: 12.5, marginBottom: 12 }
