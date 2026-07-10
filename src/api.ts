// Thin fetch wrapper around the backend API. The JWT lives in localStorage and
// is attached to every request; a 401 clears it so the UI falls back to login.
import type { Txn } from './data/transactions'

const TOKEN_KEY = 'annur_token'

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}
export function setToken(t: string | null) {
  if (t) localStorage.setItem(TOKEN_KEY, t)
  else localStorage.removeItem(TOKEN_KEY)
}

export type Role = 'admin' | 'editor'
export interface User {
  id: number
  username: string
  role: Role
  active: boolean
  created_at: string
}

export interface PrayerTimes {
  prayers: { name: string; ar: string; period: string; time: string; note: string }[]
  jumuah: string
}

class ApiError extends Error {}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { ...(options.headers as Record<string, string>) }
  if (options.body) headers['Content-Type'] = 'application/json'
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`

  const res = await fetch(`/api${path}`, { ...options, headers })
  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    /* empty / non-JSON body */
  }
  if (!res.ok) {
    if (res.status === 401) setToken(null)
    const msg = (data as { error?: string })?.error || 'সার্ভার ত্রুটি'
    throw new ApiError(msg)
  }
  return data as T
}

export const api = {
  // auth
  login: (username: string, password: string) =>
    request<{ token: string; user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  me: () => request<{ user: User }>('/auth/me'),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: true }>('/auth/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  // users (admin)
  listUsers: () => request<{ users: User[] }>('/users'),
  createUser: (username: string, password: string, role: Role) =>
    request<{ user: User }>('/users', { method: 'POST', body: JSON.stringify({ username, password, role }) }),
  updateUser: (id: number, patch: { role?: Role; active?: boolean; password?: string }) =>
    request<{ user: User }>(`/users/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),

  // transactions
  listTransactions: () => request<{ transactions: Txn[] }>('/transactions'),
  createTransaction: (t: Omit<Txn, 'id'>) =>
    request<{ transaction: Txn }>('/transactions', { method: 'POST', body: JSON.stringify(t) }),
  updateTransaction: (id: string, t: Omit<Txn, 'id'>) =>
    request<{ transaction: Txn }>(`/transactions/${id}`, { method: 'PATCH', body: JSON.stringify(t) }),
  deleteTransaction: (id: string) => request<{ ok: true }>(`/transactions/${id}`, { method: 'DELETE' }),

  // prayer times
  getPrayerTimes: () => request<PrayerTimes>('/prayer-times'),
  updatePrayerTimes: (p: PrayerTimes) =>
    request<PrayerTimes>('/prayer-times', { method: 'PUT', body: JSON.stringify(p) }),
}

export { ApiError }
