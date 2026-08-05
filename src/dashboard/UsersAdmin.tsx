import { useEffect, useState } from 'react'
import { C, F } from '../theme'
import { T, formatDateBn } from '../i18n'
import { api, ApiError, type User, type Role } from '../api'
import { card, fieldLabel, primaryBtn, subtleBtn } from './ui'

export function UsersAdmin({ currentUserId }: { currentUserId: number }) {
  const [users, setUsers] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<Role>('editor')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function load() {
    setLoading(true)
    try {
      const r = await api.listUsers()
      setUsers(r.users)
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    load()
  }, [])

  async function create() {
    setError('')
    setBusy(true)
    try {
      await api.createUser(username.trim(), password, role)
      setUsername('')
      setPassword('')
      setRole('editor')
      setShowForm(false)
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'তৈরি ব্যর্থ')
    } finally {
      setBusy(false)
    }
  }

  async function toggleActive(u: User) {
    try {
      await api.updateUser(u.id, { active: !u.active })
      await load()
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'পরিবর্তন ব্যর্থ')
    }
  }

  async function changeRole(u: User, next: Role) {
    try {
      await api.updateUser(u.id, { role: next })
      await load()
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'পরিবর্তন ব্যর্থ')
    }
  }

  async function resetPw(u: User) {
    const pw = prompt(`${u.username} — ${T.newPassword} (কমপক্ষে ৬ অক্ষর):`)
    if (!pw) return
    try {
      await api.updateUser(u.id, { password: pw })
      alert(T.saved)
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'পরিবর্তন ব্যর্থ')
    }
  }

  return (
    <div>
      <div className="admin-page-head">
        <div style={{ fontFamily: F.ui, fontSize: 20, fontWeight: 700, color: C.green }}>{T.tabUsers}</div>
        {!showForm && (
          <div className="admin-action-group">
            <button onClick={() => setShowForm(true)} style={primaryBtn}>
              + {T.addUser}
            </button>
          </div>
        )}
      </div>

      {showForm && (
        <div style={{ ...card, padding: 18, marginBottom: 18 }}>
          <div className="admin-form-grid">
            <div>
              <label style={fieldLabel}>{T.username}</label>
              <input className="filter-input" value={username} autoCapitalize="none" onChange={(e) => setUsername(e.target.value)} />
            </div>
            <div>
              <label style={fieldLabel}>{T.password}</label>
              <input className="filter-input" type="text" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <div>
              <label style={fieldLabel}>{T.role}</label>
              <select className="filter-select" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                <option value="editor">{T.roleEditor}</option>
                <option value="admin">{T.roleAdmin}</option>
              </select>
            </div>
          </div>
          {error && <div style={{ background: 'rgba(164,68,46,.1)', color: C.danger, borderRadius: 9, padding: '9px 12px', fontSize: 12.5, marginTop: 14 }}>{error}</div>}
          <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
            <button onClick={create} disabled={busy} style={{ ...primaryBtn, opacity: busy ? 0.7 : 1 }}>
              {busy ? T.saving : T.save}
            </button>
            <button onClick={() => { setShowForm(false); setError('') }} style={subtleBtn}>
              {T.cancel}
            </button>
          </div>
        </div>
      )}

      <div style={{ ...card, overflow: 'hidden' }}>
        {loading ? (
          <div style={{ padding: 24, textAlign: 'center', color: C.muted }}>…</div>
        ) : (
          users.map((u) => (
            <div className="admin-card-row" key={u.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderBottom: '1px solid rgba(15,92,74,.08)', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: C.ink }}>
                  {u.username} {u.id === currentUserId && <span style={{ fontSize: 11, color: C.muted }}>(আপনি)</span>}
                </div>
                <div style={{ fontSize: 11, color: C.muted2 }}>
                  {T.createdAt}: {formatDateBn(u.created_at.slice(0, 10))}
                </div>
              </div>

              <div className="admin-card-row__actions" style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <select
                  className="filter-select admin-input--compact"
                  style={{ width: 'auto' }}
                  value={u.role}
                  onChange={(e) => changeRole(u, e.target.value as Role)}
                >
                  <option value="editor">{T.roleEditor}</option>
                  <option value="admin">{T.roleAdmin}</option>
                </select>

                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '4px 10px',
                    borderRadius: 20,
                    background: u.active ? 'rgba(15,92,74,.12)' : 'rgba(164,68,46,.12)',
                    color: u.active ? C.green : C.danger,
                  }}
                >
                  {u.active ? T.activeLabel : T.inactiveLabel}
                </span>

                <button onClick={() => resetPw(u)} style={rowBtn}>
                  {T.resetPassword}
                </button>
                <button onClick={() => toggleActive(u)} style={{ ...rowBtn, color: u.active ? C.danger : C.green }}>
                  {u.active ? T.deactivate : T.activate}
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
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
