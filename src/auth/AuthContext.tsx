import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, clearLegacyAuthStorage, clearSessionProof, type LoginResult, type User } from '../api'

type PreAuthState = Extract<LoginResult, { challengeToken: string }> | null

interface AuthValue {
  user: User | null
  preAuth: PreAuthState
  loading: boolean
  login: (username: string, password: string) => Promise<LoginResult>
  completeMfa: (proof: { code?: string; recoveryCode?: string }) => Promise<void>
  completeEnrollment: (factorId: string, acknowledgementToken: string) => Promise<void>
  logout: () => Promise<void>
  refresh: () => Promise<void>
}

const Ctx = createContext<AuthValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [preAuth, setPreAuth] = useState<PreAuthState>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    clearLegacyAuthStorage()
    const expire = () => setUser(null)
    window.addEventListener('annur:session-expired', expire)
    api
      .session()
      .then((r) => setUser(r.user))
      .catch(() => clearSessionProof())
      .finally(() => setLoading(false))
    return () => window.removeEventListener('annur:session-expired', expire)
  }, [])

  async function login(username: string, password: string) {
    const r = await api.login(username, password)
    if (r.authState === 'authenticated') setUser(r.user)
    else setPreAuth(r)
    return r
  }

  async function completeMfa(proof: { code?: string; recoveryCode?: string }) {
    if (!preAuth) throw new Error('MFA challenge is missing')
    const r = await api.completeMfaChallenge(preAuth.challengeToken, proof)
    setPreAuth(null)
    setUser(r.user)
  }

  async function completeEnrollment(factorId: string, acknowledgementToken: string) {
    if (!preAuth) throw new Error('MFA enrollment challenge is missing')
    const r = await api.acknowledgeMfaRecovery(preAuth.challengeToken, factorId, acknowledgementToken)
    setPreAuth(null)
    setUser(r.user)
  }

  async function logout() {
    try {
      await api.logout()
    } finally {
      setUser(null)
      setPreAuth(null)
    }
  }

  async function refresh() {
    const r = await api.session()
    setUser(r.user)
  }

  return <Ctx.Provider value={{ user, preAuth, loading, login, completeMfa, completeEnrollment, logout, refresh }}>{children}</Ctx.Provider>
}

export function useAuth() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth must be used within AuthProvider')
  return v
}
