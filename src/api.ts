// Thin credentialed fetch wrapper. Authentication is held only in an HttpOnly
// cookie; the session-bound CSRF proof remains in memory for this page lifetime.
import type { Txn } from './data/transactions'

const TOKEN_KEY = 'annur_token'
const CLIENT_AUTH_VERSION = '2'
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
let csrfProof: string | null = null

export function clearLegacyAuthStorage() {
  localStorage.removeItem(TOKEN_KEY)
}

export function clearSessionProof() {
  csrfProof = null
}

function setSessionProof(value: string | null) {
  csrfProof = value
}

export type Role = 'admin' | 'editor'
export interface User {
  id: number
  username: string
  role: Role
  active: boolean
  created_at: string
}

export type LoginResult =
  | { authState: 'authenticated'; user: User; csrfToken: string }
  | { authState: 'mfa_required' | 'enrollment_required'; user: User; challengeToken: string }

export type MfaProof =
  | { code: string; recoveryCode?: never }
  | { code?: never; recoveryCode: string }

export interface PrayerTimes {
  prayers: { name: string; ar: string; period: string; time: string; note: string }[]
  jumuah: string
}

export interface FinanceSummary {
  currentBalance: number
  monthIncome: number
  monthExpense: number
  loanDue: number
  latestTransactionDate: string | null
}

export interface FamilyMember {
  id: number
  name: string
  relation?: string
  phone?: string
  active?: boolean
}

export type ContributionStatus = 'paid' | 'partial' | 'unpaid' | 'overdue' | 'not_due'

export interface ContributionPeriod {
  key: string
  label: string
  dueDate?: string
  expected: number
  paid: number
  outstanding: number
  status: ContributionStatus
}

export interface PaymentAllocation {
  periodKey: string
  amount: number
}

export interface ContributionPayment {
  id: string | number
  date: string
  amount: number
  method: string
  reference?: string
  note?: string
  voided?: boolean
  voidReason?: string | null
  allocations: PaymentAllocation[]
}

export interface FamilyReminder {
  id: number
  periodKey: string | null
  note: string
  createdAt: string
  actor?: string | null
}

export interface FamilySummary {
  id: number
  code: string
  name: string
  headName?: string
  phone?: string
  address?: string
  active: boolean
  frequency: 'monthly' | 'annual'
  amount: number
  memberCount?: number
  expected?: number
  paid?: number
  outstanding?: number
  lastPaymentDate?: string | null
  status?: ContributionStatus
}

// Tier and house choices, derived server-side from the unfiltered roster so
// narrowing the list never removes the option you would use to widen it again.
export interface FamilyFilterOptions {
  amounts: number[]
  houses: string[]
}

export interface ContributionGroup {
  key: string | number
  households: number
  expected: number
  collected: number
  outstanding: number
  collectionRate: number
}

export interface ContributionMetrics {
  year: number
  progress: { expected: number; collected: number; outstanding: number; collectionRate: number; households: number }
  statuses: Record<string, number>
  tiers: ContributionGroup[]
  houses: ContributionGroup[]
  monthly: { month: number; amount: number; cumulative: number }[]
}

// What the public site may see. Deliberately narrower than FamilySummary.
export interface PublicFamily {
  id: number
  code: string
  name: string
  headName?: string
  phone?: string
  address?: string
  frequency: 'monthly' | 'annual'
  amount: number
  expected?: number
  paid?: number
  outstanding?: number
  status?: ContributionStatus
}

export interface PublicFamilyPayment {
  date: string
  amount: number
  method?: string
  reference?: string
}

export interface PublicFamilyDetail extends PublicFamily {
  payments: PublicFamilyPayment[]
}

export interface FamilyDetail extends FamilySummary {
  address?: string
  dueDay?: number
  startDate?: string
  notes?: string
  members: FamilyMember[]
  periods: ContributionPeriod[]
  payments: ContributionPayment[]
  reminders?: FamilyReminder[]
}

export interface FamilyDraft {
  code: string
  name: string
  headName?: string
  phone?: string
  address?: string
  frequency: 'monthly' | 'annual'
  amount: number
  dueDay?: number
  startDate: string
  active: boolean
  notes?: string
}

export interface OverviewData {
  currentBalance: number
  monthIncome: number
  monthExpense: number
  monthFamilyContributions: number
  monthOtherIncome: number
  activeFamilies: number
  expected: number
  collected: number
  outstanding: number
  collectionRate: number
  loanDue?: number
  recentTransactions: Txn[]
  overdueFamilies: FamilySummary[]
}

export interface AuditEntry {
  id: number
  actor?: string | null
  action: string
  entityType: string
  entityId?: string | number
  details?: unknown
  createdAt: string
}

export interface BillingDocument {
  id: string
  name: string
  documentDate: string
  note: string
  mimeType: string
  sizeBytes: number
  createdAt: string
  uploadedBy: string | null
}

class ApiError extends Error {
  constructor(message: string, readonly status = 0, readonly code?: string) {
    super(message)
  }
}

function notifySessionExpired() {
  clearSessionProof()
  window.dispatchEvent(new Event('annur:session-expired'))
}

function notifyStepUpRequired() {
  window.dispatchEvent(new Event('annur:step-up-required'))
}

async function forceClientUpgrade() {
  clearLegacyAuthStorage()
  clearSessionProof()
  await Promise.allSettled([
    'caches' in window ? caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key)))) : Promise.resolve(),
    'serviceWorker' in navigator
      ? navigator.serviceWorker.getRegistrations().then((registrations) => Promise.all(registrations.map((item) => item.unregister())))
      : Promise.resolve(),
  ])
  window.location.reload()
}

async function request<T>(path: string, options: RequestInit = {}, allowCsrfRefresh = true, fallbackError = 'সার্ভার ত্রুটি'): Promise<T> {
  const headers: Record<string, string> = { ...(options.headers as Record<string, string>) }
  if (options.body && !(options.body instanceof FormData) && !headers['Content-Type']) headers['Content-Type'] = 'application/json'
  const method = (options.method || 'GET').toUpperCase()
  if (!SAFE_METHODS.has(method)) {
    headers['X-Client-Auth-Version'] = CLIENT_AUTH_VERSION
    if (csrfProof) headers['X-CSRF-Token'] = csrfProof
  }

  const res = await fetch(`/api${path}`, { ...options, headers, credentials: 'include' })
  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    /* empty / non-JSON body */
  }
  if (!res.ok) {
    const error = data as { error?: string; code?: string } | null
    if (res.status === 426 || error?.code === 'CLIENT_UPGRADE_REQUIRED') void forceClientUpgrade()
    if (res.status === 401) notifySessionExpired()
    if (res.status === 403 && error?.code === 'STEP_UP_REQUIRED') notifyStepUpRequired()
    if (res.status === 403 && error?.code === 'CSRF_INVALID' && allowCsrfRefresh && path !== '/auth/session') {
      const restored = await request<{ user: User; csrfToken: string }>('/auth/session', {}, false)
      setSessionProof(restored.csrfToken)
      return request<T>(path, options, false, fallbackError)
    }
    throw new ApiError(error?.error || fallbackError, res.status, error?.code)
  }
  return data as T
}

async function requestBlob(path: string): Promise<Blob> {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 30_000)
  try {
    const res = await fetch(`/api${path}`, { credentials: 'include', signal: controller.signal })
    if (!res.ok) {
      const error = await res.clone().json().catch(() => null) as { error?: string; code?: string } | null
      if (res.status === 401) notifySessionExpired()
      if (res.status === 426) void forceClientUpgrade()
      if (res.status === 403 && error?.code === 'STEP_UP_REQUIRED') notifyStepUpRequired()
      throw new ApiError(error?.error || 'Export তৈরি করা যায়নি', res.status, error?.code)
    }
    return res.blob()
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new ApiError('ব্যাকআপ তৈরি করতে বেশি সময় লাগছে। আবার চেষ্টা করুন।')
    }
    throw error
  } finally {
    window.clearTimeout(timeout)
  }
}

async function uploadBillingDocument(file: File, documentDate: string, note: string) {
  const body = new FormData()
  body.append('file', file)
  body.append('documentDate', documentDate)
  body.append('note', note)
  return request<{ document: BillingDocument }>('/admin/billing-documents', {
    method: 'POST', body,
  }, true, 'ফাইল আপলোড করা যায়নি')
}

function queryString(values: Record<string, string | number | undefined>) {
  const params = new URLSearchParams()
  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && value !== '') params.set(key, String(value))
  })
  const query = params.toString()
  return query ? `?${query}` : ''
}

export const api = {
  // auth
  login: async (username: string, password: string) => {
    const result = await request<LoginResult>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    })
    if (result.authState === 'authenticated') setSessionProof(result.csrfToken)
    return result
  },
  startMfaEnrollment: (challengeToken: string) =>
    request<{ factorId: string; secret: string; otpauthUri: string }>('/auth/mfa/enroll', {
      method: 'POST', body: JSON.stringify({ challengeToken }),
    }),
  verifyMfaEnrollment: (challengeToken: string, factorId: string, code: string) =>
    request<{ recoveryCodes: string[]; acknowledgementToken: string }>('/auth/mfa/enroll/verify', {
      method: 'POST', body: JSON.stringify({ challengeToken, factorId, code }),
    }),
  acknowledgeMfaRecovery: async (challengeToken: string, factorId: string, acknowledgementToken: string) => {
    const result = await request<{ authState: 'authenticated'; user: User; csrfToken: string }>('/auth/mfa/enroll/acknowledge', {
      method: 'POST', body: JSON.stringify({ challengeToken, factorId, acknowledgementToken }),
    })
    setSessionProof(result.csrfToken)
    return result
  },
  completeMfaChallenge: async (challengeToken: string, proof: MfaProof) => {
    const result = await request<{ authState: 'authenticated'; user: User; csrfToken: string }>('/auth/mfa/challenge', {
      method: 'POST', body: JSON.stringify({ challengeToken, ...proof }),
    })
    setSessionProof(result.csrfToken)
    return result
  },
  stepUp: async (password: string, proof: MfaProof) => {
    const result = await request<{ ok: true; csrfToken: string }>('/auth/step-up', {
      method: 'POST', body: JSON.stringify({ password, ...proof }),
    })
    setSessionProof(result.csrfToken)
    return result
  },
  session: async () => {
    const result = await request<{ user: User; csrfToken: string }>('/auth/session')
    setSessionProof(result.csrfToken)
    return result
  },
  logout: async () => {
    try {
      return await request<{ ok: true }>('/auth/logout', { method: 'POST' })
    } finally {
      clearSessionProof()
    }
  },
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
  listAdminTransactions: () => request<{ transactions: Txn[] }>('/admin/transactions'),
  createTransaction: (t: Omit<Txn, 'id'>) =>
    request<{ transaction: Txn }>('/transactions', { method: 'POST', body: JSON.stringify(t) }),
  updateTransaction: (id: string, t: Omit<Txn, 'id'>) =>
    request<{ transaction: Txn }>(`/transactions/${id}`, { method: 'PATCH', body: JSON.stringify(t) }),
  deleteTransaction: (id: string) => request<{ ok: true }>(`/transactions/${id}`, { method: 'DELETE' }),

  // public, privacy-safe aggregate accounting
  getFinanceSummary: (month?: string) =>
    request<FinanceSummary>(`/finance-summary${queryString({ month })}`),

  // dashboard accounting
  getOverview: (month: string) => {
    const [year, monthNumber] = month.split('-').map(Number)
    return request<OverviewData>(`/admin/overview${queryString({ year, month: monthNumber })}`)
  },
  listFamilies: (filters: { search?: string; year?: number; status?: string; amount?: number; house?: string } = {}) =>
    request<{ families: FamilySummary[]; options: FamilyFilterOptions }>(`/families${queryString(filters)}`),
  getContributionMetrics: (year: number) =>
    request<{ metrics: ContributionMetrics }>(`/families/metrics${queryString({ year })}`),

  // Public surface — no authentication, deliberately narrow payloads.
  listPublicFamilies: (filters: { search?: string; year?: number; status?: string; amount?: number; house?: string } = {}) =>
    request<{ families: PublicFamily[]; options: FamilyFilterOptions }>(`/public/families${queryString(filters)}`),
  getPublicFamily: (id: number, year: number) =>
    request<{ family: PublicFamilyDetail }>(`/public/families/${id}${queryString({ year })}`),
  getPublicContributionMetrics: (year: number) =>
    request<{ metrics: ContributionMetrics }>(`/public/contribution-metrics${queryString({ year })}`),
  getFamily: (id: number, year: number) =>
    request<{ family: FamilyDetail }>(`/families/${id}${queryString({ year })}`),
  createFamily: (draft: FamilyDraft) =>
    request<{ family: FamilyDetail }>('/families', { method: 'POST', body: JSON.stringify(draft) }),
  updateFamily: (id: number, draft: Partial<FamilyDraft>) =>
    request<{ family: FamilyDetail }>(`/families/${id}`, { method: 'PATCH', body: JSON.stringify(draft) }),
  addFamilyMember: (familyId: number, member: { name: string; relation?: string; phone?: string }) =>
    request<{ member: FamilyMember }>(`/families/${familyId}/members`, {
      method: 'POST',
      body: JSON.stringify(member),
    }),
  updateFamilyMember: (familyId: number, memberId: number, patch: Partial<FamilyMember>) =>
    request<{ member: FamilyMember }>(`/families/${familyId}/members/${memberId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteFamilyMember: (familyId: number, memberId: number) =>
    request<{ ok: true }>(`/families/${familyId}/members/${memberId}`, { method: 'DELETE' }),
  recordFamilyPayment: (
    familyId: number,
    payment: {
      requestId: string
      date: string
      amount: number
      method: string
      reference?: string
      note?: string
      allocations: PaymentAllocation[]
    },
  ) =>
    request<{ payment: ContributionPayment }>(`/families/${familyId}/payments`, {
      method: 'POST',
      body: JSON.stringify(payment),
    }),
  voidFamilyPayment: (paymentId: string | number, reason: string) =>
    request<{ ok: true }>(`/payments/${paymentId}`, {
      method: 'DELETE',
      body: JSON.stringify({ reason }),
    }),
  logFamilyReminder: (familyId: number, reminder: { periodKey: string; note: string }) =>
    request<{ reminder: FamilyReminder }>(`/families/${familyId}/reminders`, {
      method: 'POST',
      body: JSON.stringify(reminder),
    }),
  importFamilies: (families: FamilyDraft[]) =>
    request<{ imported: number; errors?: { row: number; error: string }[] }>('/families/import', {
      method: 'POST',
      body: JSON.stringify({ rows: families }),
    }),
  listAudit: () => request<{ entries: AuditEntry[] }>('/audit-logs'),
  listBillingDocuments: () => request<{ documents: BillingDocument[] }>('/admin/billing-documents'),
  uploadBillingDocument,
  updateBillingDocument: (id: string, documentDate: string, note: string) =>
    request<{ document: BillingDocument }>(`/admin/billing-documents/${id}`, {
      method: 'PATCH', body: JSON.stringify({ documentDate, note }),
    }),
  downloadBillingDocument: (id: string) => requestBlob(`/admin/billing-documents/${id}/file`),
  deleteBillingDocument: (id: string) =>
    request<{ ok: true }>(`/admin/billing-documents/${id}`, { method: 'DELETE' }),
  updateFinanceSettings: (loanDue: number) =>
    request<{ loanDue: number }>('/admin/finance-settings', { method: 'PUT', body: JSON.stringify({ loanDue }) }),
  downloadBackup: () => requestBlob('/admin/backup'),

  // prayer times
  getPrayerTimes: () => request<PrayerTimes>('/prayer-times'),
  updatePrayerTimes: (p: PrayerTimes) =>
    request<PrayerTimes>('/prayer-times', { method: 'PUT', body: JSON.stringify(p) }),
}

export { ApiError }
