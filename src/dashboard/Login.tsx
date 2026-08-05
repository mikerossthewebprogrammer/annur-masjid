import { useState, type FormEvent } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { C, F } from '../theme'
import { T } from '../i18n'
import { useAuth } from '../auth/AuthContext'
import { ApiError } from '../api'
import { MfaChallenge } from '../auth/MfaChallenge'
import { MfaEnrollment } from '../auth/MfaEnrollment'

export function Login() {
  const { login, preAuth } = useAuth()
  const nav = useNavigate()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const result = await login(username.trim(), password)
      if (result.authState === 'authenticated') nav('/dashboard')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'লগইন ব্যর্থ')
    } finally {
      setBusy(false)
    }
  }

  if (preAuth) return (
    <div className="admin-root admin-login-page" style={pageStyle}>
      <div style={cardStyle}>
        {preAuth.authState === 'enrollment_required'
          ? <MfaEnrollment onComplete={() => nav('/dashboard')} />
          : <MfaChallenge onComplete={() => nav('/dashboard')} />}
      </div>
    </div>
  )

  return (
    <div className="admin-root admin-login-page" style={pageStyle}>
      <form
        onSubmit={onSubmit}
        style={cardStyle}
      >
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          <div style={{ fontFamily: F.ui, color: C.goldInk, fontSize: 20, fontWeight: 700 }}>{T.masjidNameBn}</div>
          <div style={{ fontFamily: F.ui, fontSize: 20, fontWeight: 700, color: C.green, marginTop: 2 }}>{T.loginTitle}</div>
          <div style={{ fontSize: 12, color: C.muted }}>{T.loginSubtitle}</div>
        </div>

        <label style={labelSty}>{T.username}</label>
        <input className="filter-input" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoCapitalize="none" style={{ marginBottom: 14 }} />

        <label style={labelSty}>{T.password}</label>
        <input className="filter-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} style={{ marginBottom: 14 }} />

        {error && (
          <div style={{ background: 'rgba(164,68,46,.1)', color: C.danger, borderRadius: 9, padding: '9px 12px', fontSize: 12.5, marginBottom: 14 }}>
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={busy}
          style={{
            width: '100%',
            background: C.green,
            color: C.cream,
            border: 'none',
            borderRadius: 10,
            padding: '12px',
            fontWeight: 800,
            fontSize: 15,
            cursor: busy ? 'default' : 'pointer',
            fontFamily: F.ui,
            opacity: busy ? 0.7 : 1,
          }}
        >
          {busy ? T.loggingIn : T.loginButton}
        </button>

        <div style={{ textAlign: 'center', marginTop: 16 }}>
          <Link to="/" style={{ fontSize: 12.5, color: C.muted }}>
            {T.backToSite}
          </Link>
        </div>
      </form>
    </div>
  )
}

const labelSty: React.CSSProperties = {
  display: 'block',
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: '.3px',
  color: C.muted,
  marginBottom: 5,
}

const pageStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
  background: C.greenDeep,
  backgroundImage: 'radial-gradient(120% 60% at 50% 0%,#0f5c4a,#0a4034),linear-gradient(45deg,rgba(201,162,39,.08) 25%,transparent 25%,transparent 75%,rgba(201,162,39,.08) 75%)',
  backgroundSize: 'auto,24px 24px',
}

const cardStyle: React.CSSProperties = {
  width: '100%', maxWidth: 420, background: C.cream, borderRadius: 18, border: `1px solid ${C.gold}`,
  boxShadow: '0 20px 50px rgba(0,0,0,.35)', padding: 26,
}
