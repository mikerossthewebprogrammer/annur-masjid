import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, clearLegacyAuthStorage, clearSessionProof, type User } from '../api'

interface AuthValue {
  user: User | null
  loading: boolean
  login: (username: string, password: string) => Promise<void>
  logout: () => Promise<void>
  refresh: () => Promise<void>
}

const Ctx = createContext<AuthValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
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
    setUser(r.user)
  }

  async function logout() {
    try {
      await api.logout()
    } finally {
      setUser(null)
    }
  }

  async function refresh() {
    const r = await api.session()
    setUser(r.user)
  }

  return <Ctx.Provider value={{ user, loading, login, logout, refresh }}>{children}</Ctx.Provider>
}

export function useAuth() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth must be used within AuthProvider')
  return v
}
