import express from 'express'
import cors from 'cors'
import multer from 'multer'
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join, resolve } from 'node:path'
import { KMSClient } from '@aws-sdk/client-kms'
import { S3Client } from '@aws-sdk/client-s3'
import { openApplicationDatabase, resolveDatabasePath } from './db.js'
import { isPathWithin } from './database/open.js'
import { sanitizeBackupError } from './backup/alerts.js'
import { createBackupScheduler } from './backup/scheduler.js'
import { startLitestreamMonitor } from './litestream/status.js'
import { runBackupPipeline } from './backup/snapshot.js'
import { calculatePeriodSummary, generateContributionPeriods, summarizePeriods, validatePaymentAllocations } from './accounting.js'
import { contributionMetrics } from './contribution-metrics.js'
import { createAuthBoundary, publicUser, requireAdmin } from './auth.js'
import {
  argon2WritesEnabled,
  hashPassword,
  needsPasswordRehash,
  validatePassword,
  verifyLoginPassword,
  verifyPassword,
} from './security/passwords.js'
import { finalizeLoginAttempt, isAccountLocked } from './security/lockout.js'
import { clientRateLimitKeys, configureTrustProxy, consumeLoginRateLimit } from './security/rate-limit.js'
import { purposeCredentials } from './security/aws-credentials.js'
import {
  createCspReportRateLimiter,
  cspReportParser,
  installHttpSecurity,
  requireCspReportContentType,
  sanitizeCspReport,
  staticCacheHeaders,
} from './security/http.js'
import { createRuntimeAlerts } from './backup/runtime-alerts.js'
import { digest, revokeUserSessions } from './security/sessions.js'
import {
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpSecret,
  matchingTotpCounter,
  mfaConfig,
  mfaRolloutState,
  otpauthUri,
} from './security/mfa.js'
import { consumeRecoveryCode, generateRecoveryCodes, storeRecoveryCodes } from './security/recovery-codes.js'
import { requireRecentStepUp, stepUpConfig } from './security/step-up.js'
import {
  attachmentDisposition,
  billingDocumentToApi,
  cleanDocumentName,
  extensionForDocument,
  MAX_BILLING_DOCUMENT_BYTES,
  validateBillingDocument,
} from './billing-documents.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DIST_DIR = join(__dirname, '..', 'dist')
const now = () => new Date().toISOString()
const datePattern = /^\d{4}-\d{2}-\d{2}$/
const LOGIN_ERROR = 'ভুল ইউজারনেম বা পাসওয়ার্ড'
const PASSWORD_POLICY_ERROR = 'পাসওয়ার্ড কমপক্ষে ১২ অক্ষর হতে হবে এবং সাধারণ পাসওয়ার্ড ব্যবহার করা যাবে না'
const PORTABLE_RELATIONSHIPS = new Set(['parent', 'father', 'mother', 'spouse', 'child', 'son', 'daughter', 'sibling', 'brother', 'sister', 'other'])
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)
const secretHash = (value) => digest(String(value || ''))
const safeHashEqual = (expected, supplied) => {
  const a = Buffer.from(expected || '', 'hex')
  const b = Buffer.from(secretHash(supplied), 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}

function createAuthChallenge(database, userId, purpose = 'login') {
  const token = randomBytes(32).toString('base64url')
  const createdAt = now()
  database.prepare(`
    INSERT INTO auth_challenges (id,token_hash,user_id,purpose,created_at,expires_at)
    VALUES (?,?,?,?,?,?)
  `).run(randomUUID(), secretHash(token), userId, purpose, createdAt, new Date(Date.now() + 10 * 60_000).toISOString())
  return token
}

function loadAuthChallenge(database, token, purpose = 'login') {
  const challenge = database.prepare(`
    SELECT c.*,u.username,u.role,u.active,u.created_at AS user_created_at,u.auth_epoch
    FROM auth_challenges c JOIN users u ON u.id=c.user_id
    WHERE c.token_hash=? AND c.purpose=?
  `).get(secretHash(token), purpose)
  if (!challenge || challenge.consumed_at || !challenge.active || challenge.attempts >= 5 || Date.parse(challenge.expires_at) <= Date.now()) return null
  return challenge
}

function challengeUser(challenge) {
  return {
    id: challenge.user_id, username: challenge.username, role: challenge.role, active: !!challenge.active,
    created_at: challenge.user_created_at, auth_epoch: challenge.auth_epoch,
  }
}

function audit(database, actorId, action, entityType, entityId, details = {}) {
  database.prepare(
    'INSERT INTO audit_logs (actor_id,action,entity_type,entity_id,details,created_at) VALUES (?,?,?,?,?,?)',
  ).run(actorId || null, action, entityType, String(entityId), JSON.stringify(details), now())
}

function cleanText(value, max = 500) {
  return String(value ?? '').trim().slice(0, max)
}

function isDate(value) {
  if (!datePattern.test(value || '')) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function positiveInteger(value) {
  const number = Number(value)
  return Number.isInteger(number) && number > 0 ? number : null
}

function toApiTxn(row, admin = false) {
  const transaction = {
    id: row.id,
    date: row.date,
    type: row.type,
    category: row.category,
    desc: row.description,
    by: row.party,
    amount: row.amount,
  }
  // sourceType is public: the Accounts screen filters family চাঁদা vs other
  // transactions with it. It carries no household detail of its own.
  transaction.sourceType = row.source_type
  if (admin) Object.assign(transaction, {
    visibility: row.visibility,
    familyId: row.family_id,
    paymentId: row.payment_id,
  })
  return transaction
}

function validateTxn(body) {
  if (!body) return 'তথ্য প্রয়োজন'
  if (!isDate(body.date)) return 'সঠিক তারিখ দিন'
  if (body.type !== 'in' && body.type !== 'out') return 'ধরন নির্বাচন করুন'
  if (!cleanText(body.category, 120)) return 'খাত দিন'
  if (!cleanText(body.desc, 500)) return 'বিবরণ দিন'
  if (!cleanText(body.by, 200)) return 'উৎস/প্রাপক দিন'
  if (!positiveInteger(body.amount)) return 'সঠিক পরিমাণ দিন'
  if (body.visibility != null && !['public', 'private'].includes(body.visibility)) return 'Visibility must be public or private'
  return null
}

function validateFamily(body, partial = false) {
  if (!body) return 'Family information is required'
  if (!partial || body.name != null) {
    if (!cleanText(body.name, 160)) return 'Family name is required'
  }
  if (!partial || body.frequency != null) {
    if (!['monthly', 'annual'].includes(body.frequency)) return 'Frequency must be monthly or annual'
  }
  if (!partial || body.amount != null) {
    if (!positiveInteger(body.amount)) return 'Contribution amount must be a positive whole number'
  }
  if (!partial || body.startDate != null) {
    if (!isDate(body.startDate)) return 'A valid start date is required'
  }
  if (body.dueDay != null && (!Number.isInteger(Number(body.dueDay)) || Number(body.dueDay) < 1 || Number(body.dueDay) > 28)) {
    return 'Due day must be between 1 and 28'
  }
  if (body.active != null && typeof body.active !== 'boolean') return 'Active must be true or false'
  return null
}

function validateMember(body, partial = false) {
  if (!body || (!partial && !cleanText(body.name, 160))) return 'Member name is required'
  if (body.name != null && !cleanText(body.name, 160)) return 'Member name is required'
  if (body.active != null && typeof body.active !== 'boolean') return 'Active must be true or false'
  return null
}

function nextFamilyCode(database) {
  const used = new Set(database.prepare('SELECT code FROM families').all().map((row) => row.code))
  let number = used.size + 1
  while (used.has(`F${String(number).padStart(3, '0')}`)) number += 1
  return `F${String(number).padStart(3, '0')}`
}

function familyPeriods(database, family, year, paidByPeriod) {
  const base = generateContributionPeriods({
    frequency: family.contribution_frequency,
    year,
    amount: family.contribution_amount,
    startDate: family.start_date,
    dueDay: family.due_day,
  })
  const paid = paidByPeriod || new Map(database.prepare(`
      SELECT a.period_key, COALESCE(SUM(a.amount), 0) AS paid
      FROM payment_allocations a
      JOIN contribution_payments p ON p.id = a.payment_id
      WHERE p.family_id = ? AND p.voided_at IS NULL
      GROUP BY a.period_key
    `).all(family.id).map((row) => [row.period_key, row.paid]))
  return base.map((period) => {
    const dueDate = period.due_date
    return {
      key: period.period_key,
      label: period.label,
      dueDate,
      ...calculatePeriodSummary(period.expected, paid.get(period.period_key) || 0, dueDate),
    }
  })
}

function memberToApi(row) {
  return {
    id: row.id,
    name: row.name,
    relation: row.relationship,
    relationship: row.relationship,
    phone: row.phone,
    active: !!row.active,
    notes: row.notes,
  }
}

function reminderToApi(row) {
  return {
    id: row.id,
    channel: row.channel,
    periodKey: row.period_key,
    note: row.note,
    remindedAt: row.reminded_at,
    createdBy: row.created_by,
    actor: row.actor_name || null,
    createdAt: row.created_at,
  }
}

function paymentToApi(database, row, prefetchedAllocations) {
  const allocations = prefetchedAllocations || database.prepare('SELECT period_key, amount FROM payment_allocations WHERE payment_id = ? ORDER BY period_key')
    .all(row.id)
  return {
    id: row.id,
    date: row.payment_date,
    amount: row.amount,
    method: row.method,
    reference: row.reference,
    note: row.note,
    voided: !!row.voided_at,
    voidReason: row.void_reason,
    allocations: allocations.map((allocation) => ({ periodKey: allocation.period_key, amount: allocation.amount })),
  }
}

function loadFamilySummaryContext(database) {
  const paidByFamily = new Map()
  for (const row of database.prepare(`
    SELECT p.family_id, a.period_key, COALESCE(SUM(a.amount), 0) AS paid
    FROM payment_allocations a
    JOIN contribution_payments p ON p.id = a.payment_id
    WHERE p.voided_at IS NULL
    GROUP BY p.family_id, a.period_key
  `).all()) {
    if (!paidByFamily.has(row.family_id)) paidByFamily.set(row.family_id, new Map())
    paidByFamily.get(row.family_id).set(row.period_key, row.paid)
  }
  const memberCounts = new Map(database.prepare(
    'SELECT family_id, COUNT(*) AS count FROM family_members WHERE active=1 GROUP BY family_id',
  ).all().map((row) => [row.family_id, row.count]))
  const lastPayments = new Map(database.prepare(`
    SELECT family_id, MAX(payment_date) AS date
    FROM contribution_payments WHERE voided_at IS NULL GROUP BY family_id
  `).all().map((row) => [row.family_id, row.date]))
  return { paidByFamily, memberCounts, lastPayments }
}

function familySummary(database, family, year, periods, context) {
  const resolvedPeriods = periods || familyPeriods(database, family, year, context?.paidByFamily.get(family.id))
  const summary = summarizePeriods(resolvedPeriods)
  const memberCount = context
    ? context.memberCounts.get(family.id) || 0
    : database.prepare('SELECT COUNT(*) AS n FROM family_members WHERE family_id = ? AND active = 1').get(family.id).n
  const lastPayment = context
    ? context.lastPayments.get(family.id) || null
    : database.prepare('SELECT MAX(payment_date) AS date FROM contribution_payments WHERE family_id = ? AND voided_at IS NULL').get(family.id).date
  return {
    id: family.id,
    code: family.code,
    name: family.name,
    headName: family.head_name,
    phone: family.phone,
    active: !!family.active,
    address: family.address,
    frequency: family.contribution_frequency,
    amount: family.contribution_amount,
    memberCount,
    expected: summary.expected,
    paid: summary.paid,
    outstanding: summary.outstanding,
    status: summary.status,
    lastPaymentDate: lastPayment,
  }
}

// Contribution statuses come from summarizePeriods; active/inactive is the
// separate record-level axis and must stay independent of payment state.
const FAMILY_STATUS_FILTERS = ['all', 'active', 'inactive', 'paid', 'partial', 'unpaid', 'overdue', 'not_due']
const CONTRIBUTION_STATUS_FILTERS = ['paid', 'partial', 'unpaid', 'overdue', 'not_due']

function parseFamilyFilters(query) {
  const amount = Number(query?.amount)
  return {
    search: cleanText(query?.search || query?.q, 160).toLowerCase(),
    status: FAMILY_STATUS_FILTERS.includes(query?.status) ? query.status : 'all',
    amount: Number.isInteger(amount) && amount > 0 ? amount : null,
    house: cleanText(query?.house, 500),
  }
}

// Record-level filter: everything knowable without computing contribution periods.
function matchesFamilyRow(family, filters) {
  if (filters.search && ![family.code, family.name, family.head_name, family.phone]
    .some((value) => String(value || '').toLowerCase().includes(filters.search))) return false
  if (filters.amount != null && family.contribution_amount !== filters.amount) return false
  if (filters.house && family.address !== filters.house) return false
  return true
}

// Summary-level filter: needs the derived contribution status.
function matchesFamilySummary(summary, filters) {
  if (filters.status === 'active') return summary.active
  if (filters.status === 'inactive') return !summary.active
  if (CONTRIBUTION_STATUS_FILTERS.includes(filters.status)) return summary.status === filters.status
  return true
}

// Derived from the caller's full roster, never the filtered result — options
// computed after filtering collapse to the choice already selected.
function familyFilterOptions(rows) {
  return {
    amounts: [...new Set(rows.map((row) => row.contribution_amount))].sort((a, b) => b - a),
    houses: [...new Set(rows.map((row) => row.address).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'bn')),
  }
}

// Metrics always describe the whole active roster, never the filtered view, so
// the headline figures stay stable while the user narrows the list. Restricted
// to active families to match /api/overview and the public surface.
function contributionMetricsFor(database, year) {
  const rows = database.prepare('SELECT * FROM families WHERE active=1 ORDER BY code, name').all()
  const summaries = listFamilySummaries(database, rows, year, parseFamilyFilters({}))
  const payments = database.prepare(`
    SELECT p.payment_date, p.amount, p.voided_at
    FROM contribution_payments p
    JOIN families f ON f.id = p.family_id
    WHERE p.voided_at IS NULL AND f.active = 1
  `).all()
  return contributionMetrics({ summaries, payments, year })
}

function listFamilySummaries(database, rows, year, filters) {
  const summaryContext = loadFamilySummaryContext(database)
  return rows
    .filter((family) => matchesFamilyRow(family, filters))
    .map((family) => familySummary(database, family, year, undefined, summaryContext))
    .filter((summary) => matchesFamilySummary(summary, filters))
}

function familyDetail(database, family, year) {
  const periods = familyPeriods(database, family, year)
  const summary = familySummary(database, family, year, periods)
  const members = database.prepare('SELECT * FROM family_members WHERE family_id = ? ORDER BY active DESC, name').all(family.id).map(memberToApi)
  const paymentRows = database.prepare('SELECT * FROM contribution_payments WHERE family_id = ? ORDER BY payment_date DESC, created_at DESC').all(family.id)
  const allocationsByPayment = new Map()
  for (const allocation of database.prepare(`
    SELECT a.payment_id, a.period_key, a.amount FROM payment_allocations a
    JOIN contribution_payments p ON p.id=a.payment_id
    WHERE p.family_id=? ORDER BY a.period_key
  `).all(family.id)) {
    if (!allocationsByPayment.has(allocation.payment_id)) allocationsByPayment.set(allocation.payment_id, [])
    allocationsByPayment.get(allocation.payment_id).push(allocation)
  }
  const payments = paymentRows.map((row) => paymentToApi(database, row, allocationsByPayment.get(row.id) || []))
  const reminders = database.prepare(`
    SELECT r.*, u.username AS actor_name FROM reminders r
    LEFT JOIN users u ON u.id=r.created_by WHERE r.family_id = ? ORDER BY r.reminded_at DESC, r.id DESC
  `)
    .all(family.id).map(reminderToApi)
  return {
    ...summary,
    address: family.address,
    dueDay: family.due_day,
    startDate: family.start_date,
    notes: family.notes,
    members,
    periods,
    payments,
    reminders,
  }
}

function getYear(value) {
  const year = Number(value || new Date().getFullYear())
  return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : null
}

function findFamily(database, id) {
  return database.prepare('SELECT * FROM families WHERE id = ?').get(Number(id))
}

function insertFamily(database, body, actorId) {
  const code = cleanText(body.code, 40) || nextFamilyCode(database)
  const createdAt = now()
  const info = database.prepare(`
    INSERT INTO families
      (code,name,head_name,phone,address,active,contribution_frequency,contribution_amount,due_day,start_date,notes,created_by,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
  `).run(
    code,
    cleanText(body.name, 160),
    cleanText(body.headName, 160),
    cleanText(body.phone, 80),
    cleanText(body.address, 500),
    body.active === false ? 0 : 1,
    body.frequency,
    Number(body.amount),
    Number(body.dueDay || 1),
    body.startDate,
    cleanText(body.notes, 2000),
    actorId,
    createdAt,
  )
  audit(database, actorId, 'family.create', 'family', info.lastInsertRowid, { code, name: cleanText(body.name, 160) })
  return database.prepare('SELECT * FROM families WHERE id = ?').get(info.lastInsertRowid)
}

function financeSettings(database) {
  const row = database.prepare("SELECT value FROM settings WHERE key='finance_settings'").get()
  if (!row) return { loanDue: 40000 }
  const parsed = JSON.parse(row.value)
  const loanDue = Number(parsed.loanDue)
  if (!Number.isInteger(loanDue) || loanDue < 0) throw new Error('Stored finance settings are invalid')
  return { loanDue }
}

export function createApp(database, options = {}) {
  if (!database) throw new Error('createApp requires an explicit database connection')
  const env = options.env ?? process.env
  const allowArgon2Writes = argon2WritesEnabled(env)
  const mfa = mfaConfig(env)
  const stepUp = stepUpConfig(env, mfa.mode)
  const requireStepUp = requireRecentStepUp(stepUp)
  const billingDocumentsDir = resolve(options.billingDocumentsDir
    || env.BILLING_DOCUMENTS_DIR
    || join(dirname(resolveDatabasePath(env)), 'billing-documents'))
  if (env.NODE_ENV === 'production' && env.RAILWAY_VOLUME_MOUNT_PATH && !isPathWithin(billingDocumentsDir, env.RAILWAY_VOLUME_MOUNT_PATH)) {
    throw new Error('Production billing document storage must be inside RAILWAY_VOLUME_MOUNT_PATH.')
  }
  let billingDocumentsReady
  const ensureBillingDocumentsDir = () => {
    billingDocumentsReady ||= mkdir(billingDocumentsDir, { recursive: true, mode: 0o700 })
    return billingDocumentsReady
  }
  const billingDocumentUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_BILLING_DOCUMENT_BYTES, files: 1, fields: 2 },
  }).single('file')
  const parseBillingDocumentUpload = (req, res, next) => billingDocumentUpload(req, res, (error) => {
    if (!error) return next()
    error.status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400
    next(error)
  })
  const app = express()
  configureTrustProxy(app, env)
  installHttpSecurity(app, { env })
  const auth = createAuthBoundary(database, { env })
  const portableExportKey = env.PORTABLE_EXPORT_PSEUDONYM_KEY || (env.NODE_ENV === 'production' ? null : auth.config.csrfSecret)
  const exportId = (type, value) => value == null
    ? null
    : createHmac('sha256', portableExportKey).update(`portable:v1:${type}:${value}`).digest('base64url').slice(0, 22)
  app.use(cors({
    credentials: true,
    origin(origin, callback) {
      callback(null, !origin || auth.origins.has(origin.replace(/\/$/, '')))
    },
    allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Client-Auth-Version'],
  }))
  app.post(
    '/api/security/csp-report',
    createCspReportRateLimiter(options.cspReportRateLimit),
    requireCspReportContentType,
    cspReportParser,
    asyncRoute(async (req, res) => {
    const report = sanitizeCspReport(req.body)
    if (!auth.origins.has(report.documentOrigin)) return res.status(204).end()
    try {
      await options.externalAlerts?.event?.('security.csp_violation', { csp: report })
    } catch (error) {
      options.onSecurityAlertError?.(sanitizeBackupError(error))
    }
    res.status(204).end()
    }),
  )
  app.use(express.json({ limit: '1mb' }))
  app.use((req, res, next) => req.path.startsWith('/api/') ? auth.loadAuthentication(req, res, next) : next())
  app.use(auth.requestBoundary)
  const currentAuth = auth.requireAuth

  const activeFactor = (userId, readyOnly = false) => database.prepare(`
    SELECT * FROM mfa_factors
    WHERE user_id=? AND disabled_at IS NULL ${readyOnly ? "AND status='verified' AND recovery_acknowledged_at IS NOT NULL" : ''}
    ORDER BY created_at DESC LIMIT 1
  `).get(userId)

  const verifyFactorProof = (userId, body, acceptedAt = now()) => {
    const factor = activeFactor(userId, true)
    if (!factor) return { ok: false }
    if (body?.recoveryCode) {
      const consumed = consumeRecoveryCode(database, userId, factor.id, body.recoveryCode, acceptedAt)
      return { ok: consumed, factor, recovery: consumed }
    }
    const secret = decryptTotpSecret(factor, mfa)
    const counter = matchingTotpCounter(secret, body?.code)
    if (counter == null || counter <= Number(factor.last_accepted_counter ?? -1)) return { ok: false, factor }
    const changed = database.prepare(`
      UPDATE mfa_factors SET last_accepted_counter=?
      WHERE id=? AND (last_accepted_counter IS NULL OR last_accepted_counter<?)
    `).run(counter, factor.id, counter).changes
    return { ok: changed === 1, factor, counter }
  }

  // ---------- Auth ----------
  app.post('/api/auth/login', asyncRoute(async (req, res) => {
    const username = typeof req.body?.username === 'string' ? req.body.username.trim().slice(0, 160) : ''
    const password = typeof req.body?.password === 'string' ? req.body.password : ''
    const rateLimit = consumeLoginRateLimit(database, clientRateLimitKeys(req.ip), options.loginRateLimit)
    if (!rateLimit.allowed) return res.status(429).json({ error: LOGIN_ERROR })
    const user = username ? database.prepare('SELECT * FROM users WHERE username = ?').get(username) : null
    const passwordValid = await verifyLoginPassword(password, user?.password_hash)

    if (!user) return res.status(401).json({ error: LOGIN_ERROR })

    let replacementHash = null
    if (passwordValid && user.active && !isAccountLocked(user) && allowArgon2Writes && needsPasswordRehash(user.password_hash)) {
      replacementHash = await hashPassword(password, { argon2Writes: true })
    }
    const result = finalizeLoginAttempt(database, {
      userId: user.id,
      expectedHash: user.password_hash,
      passwordValid,
      replacementHash,
    }, options.accountLockout)
    if (!result.authenticated) return res.status(401).json({ error: LOGIN_ERROR })
    if (result.user.role === 'admin' && mfa.mode !== 'off') {
      const factor = activeFactor(result.user.id, true)
      const challengeToken = createAuthChallenge(database, result.user.id)
      return res.json({
        authState: factor ? 'mfa_required' : 'enrollment_required',
        challengeToken,
        user: publicUser(result.user),
      })
    }
    const session = auth.issueSession(req, res, result.user)
    res.json({
      authState: 'authenticated',
      user: publicUser(result.user),
      csrfToken: session.csrfToken,
    })
  }))

  app.post('/api/auth/mfa/enroll', (req, res) => {
    if (!mfa.available) return res.status(503).json({ error: 'MFA encryption is not configured', code: 'MFA_UNAVAILABLE' })
    const challenge = loadAuthChallenge(database, req.body?.challengeToken)
    if (!challenge || challenge.role !== 'admin') return res.status(401).json({ error: 'MFA enrollment expired', code: 'MFA_CHALLENGE_INVALID' })
    if (activeFactor(challenge.user_id, true)) return res.status(409).json({ error: 'MFA is already enrolled' })
    const factorId = randomUUID()
    const secret = generateTotpSecret()
    const encrypted = encryptTotpSecret(secret, challenge.user_id, factorId, mfa)
    database.transaction(() => {
      database.prepare("DELETE FROM mfa_factors WHERE user_id=? AND status='pending' AND disabled_at IS NULL").run(challenge.user_id)
      database.prepare(`
        INSERT INTO mfa_factors (id,user_id,status,key_version,secret_ciphertext,secret_iv,secret_tag,created_at)
        VALUES (?,?,?,?,?,?,?,?)
      `).run(factorId, challenge.user_id, 'pending', encrypted.keyVersion, encrypted.ciphertext, encrypted.iv, encrypted.tag, now())
    })()
    res.json({ factorId, secret, otpauthUri: otpauthUri(secret, challenge.username, mfa) })
  })

  app.post('/api/auth/mfa/enroll/verify', (req, res) => {
    const challenge = loadAuthChallenge(database, req.body?.challengeToken)
    const factor = challenge && database.prepare("SELECT * FROM mfa_factors WHERE id=? AND user_id=? AND status='pending' AND disabled_at IS NULL")
      .get(req.body?.factorId, challenge.user_id)
    if (!challenge || !factor) return res.status(401).json({ error: 'MFA enrollment expired', code: 'MFA_CHALLENGE_INVALID' })
    const secret = decryptTotpSecret(factor, mfa)
    const counter = matchingTotpCounter(secret, req.body?.code)
    if (counter == null) {
      database.prepare('UPDATE auth_challenges SET attempts=attempts+1 WHERE id=?').run(challenge.id)
      return res.status(400).json({ error: 'ভুল যাচাইকরণ কোড', code: 'MFA_CODE_INVALID' })
    }
    const recoveryCodes = generateRecoveryCodes()
    const acknowledgementToken = randomBytes(32).toString('base64url')
    database.transaction(() => {
      database.prepare(`
        UPDATE mfa_factors SET status='verified',verified_at=?,last_accepted_counter=?,recovery_ack_hash=? WHERE id=?
      `).run(now(), counter, secretHash(acknowledgementToken), factor.id)
      storeRecoveryCodes(database, challenge.user_id, factor.id, recoveryCodes)
      audit(database, challenge.user_id, 'mfa.enroll_verified', 'user', challenge.user_id)
    })()
    res.json({ recoveryCodes, acknowledgementToken })
  })

  app.post('/api/auth/mfa/enroll/acknowledge', (req, res) => {
    const challenge = loadAuthChallenge(database, req.body?.challengeToken)
    const factor = challenge && database.prepare(`
      SELECT * FROM mfa_factors WHERE id=? AND user_id=? AND status='verified' AND disabled_at IS NULL
    `).get(req.body?.factorId, challenge.user_id)
    if (!challenge || !factor || factor.recovery_acknowledged_at || !safeHashEqual(factor.recovery_ack_hash, req.body?.acknowledgementToken)) {
      return res.status(400).json({ error: 'Recovery code acknowledgement is invalid', code: 'MFA_ACK_INVALID' })
    }
    const acceptedAt = now()
    const user = challengeUser(challenge)
    const session = database.transaction(() => {
      database.prepare('UPDATE mfa_factors SET recovery_acknowledged_at=?,recovery_ack_hash=NULL WHERE id=?').run(acceptedAt, factor.id)
      database.prepare('UPDATE auth_challenges SET consumed_at=? WHERE id=?').run(acceptedAt, challenge.id)
      audit(database, challenge.user_id, 'mfa.enroll_completed', 'user', challenge.user_id)
      return auth.createSessionRecord(req, user, { mfaVerifiedAt: acceptedAt, stepUpAt: acceptedAt })
    })()
    auth.attachSession(res, session)
    res.json({ authState: 'authenticated', user: publicUser(user), csrfToken: session.csrfToken })
  })

  app.post('/api/auth/mfa/challenge', (req, res) => {
    const challenge = loadAuthChallenge(database, req.body?.challengeToken)
    if (!challenge) return res.status(401).json({ error: 'MFA challenge expired', code: 'MFA_CHALLENGE_INVALID' })
    const acceptedAt = now()
    const user = challengeUser(challenge)
    const transition = database.transaction(() => {
      const proof = verifyFactorProof(challenge.user_id, req.body, acceptedAt)
      if (!proof.ok) return { proof }
      database.prepare('UPDATE auth_challenges SET consumed_at=? WHERE id=?').run(acceptedAt, challenge.id)
      audit(database, challenge.user_id, proof.recovery ? 'mfa.recovery_used' : 'mfa.challenge_completed', 'user', challenge.user_id)
      const session = auth.createSessionRecord(req, user, { mfaVerifiedAt: acceptedAt, stepUpAt: acceptedAt })
      return { proof, session }
    })()
    if (!transition.proof.ok) {
      database.prepare('UPDATE auth_challenges SET attempts=attempts+1 WHERE id=?').run(challenge.id)
      return res.status(400).json({ error: 'ভুল যাচাইকরণ কোড', code: 'MFA_CODE_INVALID' })
    }
    auth.attachSession(res, transition.session)
    res.json({ authState: 'authenticated', user: publicUser(user), csrfToken: transition.session.csrfToken })
  })

  app.get('/api/auth/mfa/status', currentAuth, (req, res) => {
    const factor = activeFactor(req.user.sub, true)
    const remainingCodes = factor ? database.prepare('SELECT COUNT(*) AS count FROM mfa_recovery_codes WHERE factor_id=? AND used_at IS NULL').get(factor.id).count : 0
    res.json({ enrolled: !!factor, recoveryCodesRemaining: remainingCodes, rollout: mfaRolloutState(database, mfa.mode) })
  })

  app.post('/api/auth/step-up', currentAuth, auth.requireSession, asyncRoute(async (req, res) => {
    const rateLimit = consumeLoginRateLimit(
      database,
      clientRateLimitKeys(req.ip).map((key) => `step-up:user:${req.user.sub}:${key}`),
      { limit: 10, ...(options.mfaRateLimit || {}) },
    )
    if (!rateLimit.allowed) return res.status(429).json({ error: 'পরিচয় যাচাই করা যায়নি' })
    const user = database.prepare('SELECT * FROM users WHERE id=?').get(req.user.sub)
    if (!user || !await verifyPassword(req.body?.password || '', user.password_hash)) return res.status(400).json({ error: 'বর্তমান পাসওয়ার্ড ভুল' })
    const acceptedAt = now()
    const transition = database.transaction(() => {
      const proof = verifyFactorProof(user.id, req.body, acceptedAt)
      if (!proof.ok) return { proof }
      audit(database, user.id, proof.recovery ? 'mfa.recovery_step_up' : 'auth.step_up', 'user', user.id)
      return { proof, session: auth.createSessionRecord(req, user, { mfaVerifiedAt: acceptedAt, stepUpAt: acceptedAt }) }
    })()
    if (!transition.proof.ok) return res.status(400).json({ error: 'ভুল যাচাইকরণ কোড', code: 'MFA_CODE_INVALID' })
    auth.attachSession(res, transition.session)
    res.json({ ok: true, csrfToken: transition.session.csrfToken })
  }))

  app.post('/api/auth/mfa/disable', currentAuth, auth.requireSession, requireStepUp, asyncRoute(async (req, res) => {
    const user = database.prepare('SELECT * FROM users WHERE id=?').get(req.user.sub)
    if (!user || !await verifyPassword(req.body?.password || '', user.password_hash)) return res.status(400).json({ error: 'বর্তমান পাসওয়ার্ড ভুল' })
    const rollout = mfaRolloutState(database, mfa.mode)
    if (user.role === 'admin' && rollout.effectiveMode === 'required' && rollout.readyAdmins <= rollout.minimumReadyAdmins) {
      return res.status(409).json({ error: 'Required MFA needs at least two recovery-ready administrators', code: 'MFA_ANTI_LOCKOUT' })
    }
    const acceptedAt = now()
    const disabled = database.transaction(() => {
      const proof = verifyFactorProof(user.id, req.body, acceptedAt)
      if (!proof.ok) return false
      database.prepare("UPDATE mfa_factors SET status='disabled',disabled_at=? WHERE user_id=? AND disabled_at IS NULL").run(acceptedAt, user.id)
      revokeUserSessions(database, user.id, 'mfa_disabled')
      audit(database, user.id, 'mfa.disabled', 'user', user.id)
      return true
    })()
    if (!disabled) return res.status(400).json({ error: 'ভুল যাচাইকরণ কোড', code: 'MFA_CODE_INVALID' })
    auth.clearSession(req, res, 'mfa_disabled')
    res.json({ ok: true })
  }))

  app.post('/api/admin/users/:id/mfa/reset', currentAuth, auth.requireSession, requireAdmin, requireStepUp, (req, res) => {
    const target = database.prepare('SELECT * FROM users WHERE id=?').get(Number(req.params.id))
    if (!target) return res.status(404).json({ error: 'ব্যবহারকারী পাওয়া যায়নি' })
    const factor = activeFactor(target.id, true)
    if (!factor) return res.status(404).json({ error: 'MFA enrollment not found' })
    const rollout = mfaRolloutState(database, mfa.mode)
    if (target.role === 'admin' && rollout.effectiveMode === 'required' && rollout.readyAdmins <= rollout.minimumReadyAdmins) {
      return res.status(409).json({ error: 'Required MFA needs at least two recovery-ready administrators', code: 'MFA_ANTI_LOCKOUT' })
    }
    database.transaction(() => {
      database.prepare("UPDATE mfa_factors SET status='disabled',disabled_at=? WHERE id=?").run(now(), factor.id)
      revokeUserSessions(database, target.id, 'mfa_admin_reset')
      audit(database, req.user.sub, 'mfa.admin_reset', 'user', target.id)
    })()
    res.json({ ok: true })
  })

  app.get('/api/auth/session', currentAuth, auth.requireSession, (req, res) => {
    res.json({ user: publicUser(req.user), csrfToken: req.session.csrfToken })
  })

  app.get('/api/auth/me', currentAuth, (req, res) => {
    res.json({ user: publicUser(req.user) })
  })

  app.post('/api/auth/logout', currentAuth, (req, res) => {
    auth.clearSession(req, res)
    res.json({ ok: true })
  })

  app.post('/api/auth/password', currentAuth, requireStepUp, asyncRoute(async (req, res) => {
    const { currentPassword, newPassword } = req.body || {}
    if (!validatePassword(newPassword).ok) return res.status(400).json({ error: PASSWORD_POLICY_ERROR })
    const user = database.prepare('SELECT * FROM users WHERE id = ?').get(req.user.sub)
    if (!user || !await verifyPassword(currentPassword || '', user.password_hash)) return res.status(400).json({ error: 'বর্তমান পাসওয়ার্ড ভুল' })
    const passwordHash = await hashPassword(newPassword, { argon2Writes: allowArgon2Writes })
    database.transaction(() => {
      database.prepare('UPDATE users SET password_hash = ?, failed_login_attempts=0, locked_until=NULL, last_failed_login_at=NULL WHERE id = ?')
        .run(passwordHash, user.id)
      revokeUserSessions(database, user.id, 'password_changed')
    })()
    auth.clearSession(req, res, 'password_changed')
    res.json({ ok: true })
  }))

  // ---------- Users ----------
  app.get('/api/users', currentAuth, requireAdmin, (_req, res) => {
    res.json({ users: database.prepare('SELECT * FROM users ORDER BY created_at').all().map(publicUser) })
  })

  app.post('/api/users', currentAuth, requireAdmin, requireStepUp, asyncRoute(async (req, res) => {
    const { username, password, role } = req.body || {}
    if (!username || !password) return res.status(400).json({ error: 'ইউজারনেম ও পাসওয়ার্ড দিন' })
    if (!validatePassword(password).ok) return res.status(400).json({ error: PASSWORD_POLICY_ERROR })
    if (database.prepare('SELECT id FROM users WHERE username = ?').get(username)) return res.status(409).json({ error: 'এই ইউজারনেম আগে থেকেই আছে' })
    const passwordHash = await hashPassword(password, { argon2Writes: allowArgon2Writes })
    const info = database.prepare('INSERT INTO users (username,password_hash,role,active,created_at) VALUES (?,?,?,1,?)')
      .run(username, passwordHash, role === 'admin' ? 'admin' : 'editor', now())
    res.status(201).json({ user: publicUser(database.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid)) })
  }))

  app.patch('/api/users/:id', currentAuth, requireAdmin, requireStepUp, asyncRoute(async (req, res) => {
    const id = Number(req.params.id)
    const user = database.prepare('SELECT * FROM users WHERE id = ?').get(id)
    if (!user) return res.status(404).json({ error: 'ব্যবহারকারী পাওয়া যায়নি' })
    const { role, active, password } = req.body || {}
    if (password && !validatePassword(password).ok) return res.status(400).json({ error: PASSWORD_POLICY_ERROR })
    const passwordHash = password ? await hashPassword(password, { argon2Writes: allowArgon2Writes }) : null
    if ((role === 'editor' || active === false) && user.role === 'admin') {
      const admins = database.prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin' AND active=1").get().n
      if (admins <= 1) return res.status(400).json({ error: 'শেষ সক্রিয় অ্যাডমিনকে পরিবর্তন করা যাবে না' })
      const rollout = mfaRolloutState(database, mfa.mode)
      if (activeFactor(user.id, true) && rollout.effectiveMode === 'required' && rollout.readyAdmins <= rollout.minimumReadyAdmins) {
        return res.status(409).json({ error: 'Required MFA needs at least two recovery-ready administrators', code: 'MFA_ANTI_LOCKOUT' })
      }
    }
    const securityChanged = role === 'admin' || role === 'editor' || typeof active === 'boolean' || !!passwordHash
    database.transaction(() => {
      if (role === 'admin' || role === 'editor') database.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id)
      if (typeof active === 'boolean') database.prepare('UPDATE users SET active = ? WHERE id = ?').run(active ? 1 : 0, id)
      if (passwordHash) database.prepare('UPDATE users SET password_hash = ?, failed_login_attempts=0, locked_until=NULL, last_failed_login_at=NULL WHERE id = ?').run(passwordHash, id)
      if (securityChanged) revokeUserSessions(database, id, 'account_security_changed')
    })()
    res.json({ user: publicUser(database.prepare('SELECT * FROM users WHERE id = ?').get(id)) })
  }))

  // ---------- Transactions and public finance ----------
  app.get('/api/transactions', (_req, res) => {
    const rows = database.prepare("SELECT * FROM transactions WHERE visibility='public' AND voided_at IS NULL ORDER BY date DESC, id DESC").all()
    res.json({ transactions: rows.map((row) => toApiTxn(row)) })
  })

  const listAdminTransactions = (_req, res) => {
    const rows = database.prepare('SELECT * FROM transactions WHERE voided_at IS NULL ORDER BY date DESC, id DESC').all()
    res.json({ transactions: rows.map((row) => toApiTxn(row, true)) })
  }
  app.get('/api/admin/transactions', currentAuth, listAdminTransactions)

  app.get('/api/finance-summary', (req, res) => {
    const selectedMonth = /^\d{4}-\d{2}$/.test(req.query.month || '')
      ? req.query.month
      : new Date().toISOString().slice(0, 7)
    const totals = database.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN type='in' THEN amount ELSE 0 END), 0) AS total_income,
        COALESCE(SUM(CASE WHEN type='out' THEN amount ELSE 0 END), 0) AS total_expense
      FROM transactions WHERE voided_at IS NULL
    `).get()
    const monthly = database.prepare(`
      SELECT substr(date,1,7) AS month,
        SUM(CASE WHEN type='in' THEN amount ELSE 0 END) AS income,
        SUM(CASE WHEN type='out' THEN amount ELSE 0 END) AS expense
      FROM transactions WHERE voided_at IS NULL GROUP BY substr(date,1,7) ORDER BY month DESC
    `).all()
    const selected = monthly.find((row) => row.month === selectedMonth) || { income: 0, expense: 0 }
    const latest = database.prepare('SELECT MAX(date) AS date FROM transactions WHERE voided_at IS NULL').get()
    res.json({
      currentBalance: totals.total_income - totals.total_expense,
      monthIncome: selected.income,
      monthExpense: selected.expense,
      totalIncome: totals.total_income,
      totalExpense: totals.total_expense,
      loanDue: financeSettings(database).loanDue,
      latestTransactionDate: latest.date,
      monthly,
    })
  })

  app.post('/api/transactions', currentAuth, (req, res) => {
    const error = validateTxn(req.body)
    if (error) return res.status(400).json({ error })
    const { date, type, category, desc, by } = req.body
    const id = `t-${randomUUID()}`
    const create = database.transaction(() => {
      database.prepare(`
        INSERT INTO transactions
          (id,date,type,category,description,party,amount,created_by,created_at,visibility,source_type)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)
      `).run(id, date, type, cleanText(category, 120), cleanText(desc, 500), cleanText(by, 200), Number(req.body.amount), req.user.sub, now(), req.body.visibility || 'public', 'manual')
      audit(database, req.user.sub, 'transaction.create', 'transaction', id, { type, amount: Number(req.body.amount), visibility: req.body.visibility || 'public' })
    })
    create()
    res.status(201).json({ transaction: toApiTxn(database.prepare('SELECT * FROM transactions WHERE id = ?').get(id), true) })
  })

  app.patch('/api/transactions/:id', currentAuth, (req, res) => {
    const row = database.prepare('SELECT * FROM transactions WHERE id = ? AND voided_at IS NULL').get(req.params.id)
    if (!row) return res.status(404).json({ error: 'লেনদেন পাওয়া যায়নি' })
    if (row.source_type !== 'manual') return res.status(409).json({ error: 'Void or edit the linked contribution payment instead' })
    const error = validateTxn(req.body)
    if (error) return res.status(400).json({ error })
    const update = database.transaction(() => {
      database.prepare(`
        UPDATE transactions SET date=?,type=?,category=?,description=?,party=?,amount=?,visibility=?,updated_at=? WHERE id=?
      `).run(req.body.date, req.body.type, cleanText(req.body.category, 120), cleanText(req.body.desc, 500), cleanText(req.body.by, 200), Number(req.body.amount), req.body.visibility || row.visibility, now(), row.id)
      audit(database, req.user.sub, 'transaction.update', 'transaction', row.id, { amount: Number(req.body.amount), visibility: req.body.visibility || row.visibility })
    })
    update()
    res.json({ transaction: toApiTxn(database.prepare('SELECT * FROM transactions WHERE id = ?').get(row.id), true) })
  })

  app.delete('/api/transactions/:id', currentAuth, requireAdmin, (req, res) => {
    const row = database.prepare('SELECT * FROM transactions WHERE id = ? AND voided_at IS NULL').get(req.params.id)
    if (!row) return res.status(404).json({ error: 'লেনদেন পাওয়া যায়নি' })
    if (row.source_type !== 'manual' || row.payment_id) return res.status(409).json({ error: 'Void the linked contribution payment instead' })
    const reason = cleanText(req.body?.reason, 500) || 'Voided by administrator'
    database.transaction(() => {
      database.prepare('UPDATE transactions SET voided_at=?,voided_by=?,void_reason=?,updated_at=? WHERE id=?')
        .run(now(), req.user.sub, reason, now(), row.id)
      audit(database, req.user.sub, 'transaction.void', 'transaction', row.id, { reason, amount: row.amount })
    })()
    res.json({ ok: true })
  })

  // ---------- Overview ----------
  const overview = (req, res) => {
    const combinedMonth = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : null
    const year = getYear(combinedMonth ? combinedMonth.slice(0, 4) : req.query.year)
    const month = Number(combinedMonth ? combinedMonth.slice(5, 7) : req.query.month || new Date().getMonth() + 1)
    if (!year || !Number.isInteger(month) || month < 1 || month > 12) return res.status(400).json({ error: 'Invalid year or month' })
    const monthKey = `${year}-${String(month).padStart(2, '0')}`
    const cash = database.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN type='in' THEN amount ELSE 0 END),0) AS income,
        COALESCE(SUM(CASE WHEN type='out' THEN amount ELSE 0 END),0) AS expense,
        COALESCE(SUM(CASE WHEN type='in' AND source_type IN ('contribution','family_contribution') THEN amount ELSE 0 END),0) AS family_contributions,
        COALESCE(SUM(CASE WHEN type='in' AND source_type NOT IN ('contribution','family_contribution') THEN amount ELSE 0 END),0) AS other_income
      FROM transactions WHERE voided_at IS NULL AND substr(date,1,7)=?
    `).get(monthKey)
    const allCash = database.prepare(`
      SELECT COALESCE(SUM(CASE WHEN type='in' THEN amount ELSE -amount END),0) AS balance
      FROM transactions WHERE voided_at IS NULL
    `).get()
    const families = database.prepare('SELECT * FROM families WHERE active=1 ORDER BY code').all()
    const summaryContext = loadFamilySummaryContext(database)
    let expected = 0
    let collected = 0
    const overdueFamilies = []
    const selectedEnd = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)
    const today = new Date().toISOString().slice(0, 10)
    const asOf = selectedEnd < today ? selectedEnd : today
    for (const family of families) {
      const periods = familyPeriods(database, family, year, summaryContext.paidByFamily.get(family.id))
      const selected = family.contribution_frequency === 'annual'
        ? periods.filter((period) => period.dueDate.slice(0, 7) === monthKey)
        : periods.filter((period) => period.key === monthKey)
      expected += selected.reduce((sum, period) => sum + period.expected, 0)
      collected += selected.reduce((sum, period) => sum + period.paid, 0)
      const overdue = periods.filter((period) => period.dueDate <= asOf && period.outstanding > 0)
      if (overdue.length) {
        const row = familySummary(database, family, year, periods, summaryContext)
        overdueFamilies.push({
          ...row,
          outstanding: overdue.reduce((sum, period) => sum + period.outstanding, 0),
        })
      }
    }
    const recent = database.prepare('SELECT * FROM transactions WHERE voided_at IS NULL ORDER BY date DESC, created_at DESC LIMIT 10').all()
    res.json({
      currentBalance: allCash.balance,
      monthIncome: cash.income,
      monthExpense: cash.expense,
      monthFamilyContributions: cash.family_contributions,
      monthOtherIncome: cash.other_income,
      activeFamilies: families.length,
      expected,
      collected,
      outstanding: Math.max(0, expected - collected),
      collectionRate: expected ? Math.round((collected / expected) * 1000) / 10 : 0,
      loanDue: financeSettings(database).loanDue,
      recentTransactions: recent.map((row) => toApiTxn(row, true)),
      overdueFamilies,
    })
  }
  app.get('/api/admin/overview', currentAuth, overview)
  app.get('/api/overview', currentAuth, overview)

  // ---------- Families ----------
  // Every field the public site may show is named here. A column added to the
  // families table, or a field added to familySummary for the dashboard, stays
  // private until someone adds it to this projection on purpose.
  const publicFamily = (summary) => ({
    id: summary.id,
    code: summary.code,
    name: summary.name,
    headName: summary.headName,
    phone: summary.phone,
    address: summary.address,
    frequency: summary.frequency,
    amount: summary.amount,
    expected: summary.expected,
    paid: summary.paid,
    outstanding: summary.outstanding,
    status: summary.status,
  })

  const publicPayment = (row) => ({
    date: row.payment_date,
    amount: row.amount,
    method: row.method,
    reference: row.reference,
  })

  const activeFamilyRows = () =>
    database.prepare('SELECT * FROM families WHERE active=1 ORDER BY code, name').all()

  app.get('/api/public/families', (req, res) => {
    const year = getYear(req.query.year)
    if (!year) return res.status(400).json({ error: 'Invalid year' })
    const rows = activeFamilyRows()
    const families = listFamilySummaries(database, rows, year, parseFamilyFilters(req.query)).map(publicFamily)
    res.json({ families, options: familyFilterOptions(rows) })
  })

  app.get('/api/public/contribution-metrics', (req, res) => {
    const year = getYear(req.query.year)
    if (!year) return res.status(400).json({ error: 'Invalid year' })
    res.json({ metrics: contributionMetricsFor(database, year) })
  })

  app.get('/api/public/families/:id', (req, res) => {
    const year = getYear(req.query.year)
    if (!year) return res.status(400).json({ error: 'Invalid year' })
    const family = findFamily(database, req.params.id)
    // Deactivated households leave the public roster entirely, including by id.
    if (!family || !family.active) return res.status(404).json({ error: 'Family not found' })
    const summary = familySummary(database, family, year, undefined, loadFamilySummaryContext(database))
    const payments = database.prepare(`
      SELECT payment_date, amount, method, reference
      FROM contribution_payments
      WHERE family_id = ? AND voided_at IS NULL
      ORDER BY payment_date DESC
    `).all(family.id)
    res.json({ family: { ...publicFamily(summary), payments: payments.map(publicPayment) } })
  })

  app.get('/api/families', currentAuth, (req, res) => {
    const year = getYear(req.query.year)
    if (!year) return res.status(400).json({ error: 'Invalid year' })
    const rows = database.prepare('SELECT * FROM families ORDER BY active DESC, code, name').all()
    const families = listFamilySummaries(database, rows, year, parseFamilyFilters(req.query))
    res.json({ families, options: familyFilterOptions(rows) })
  })

  app.post('/api/families', currentAuth, requireAdmin, (req, res, next) => {
    const error = validateFamily(req.body)
    if (error) return res.status(400).json({ error })
    try {
      const family = database.transaction(() => insertFamily(database, req.body, req.user.sub))()
      res.status(201).json({ family: familyDetail(database, family, Number(req.body.startDate.slice(0, 4))) })
    } catch (caught) {
      if (caught.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'Family code already exists' })
      next(caught)
    }
  })

  app.post('/api/families/import', currentAuth, requireAdmin, (req, res) => {
    const importRows = req.body?.rows || req.body?.families
    if (!Array.isArray(importRows) || importRows.length === 0 || importRows.length > 1000) {
      return res.status(400).json({ error: 'Provide between 1 and 1000 rows' })
    }
    const errors = []
    let imported = 0
    importRows.forEach((raw, index) => {
      const body = {
        code: raw.code || raw.family_code,
        name: raw.name || raw.family_name,
        headName: raw.headName ?? raw.head_name ?? '',
        phone: raw.phone ?? '',
        address: raw.address ?? '',
        active: raw.active == null ? true : raw.active === true || String(raw.active).toLowerCase() === 'true',
        frequency: raw.frequency || raw.contribution_frequency || 'monthly',
        amount: Number(raw.amount || raw.contribution_amount),
        dueDay: Number(raw.dueDay || raw.due_day || 1),
        startDate: raw.startDate || raw.start_date,
        notes: raw.notes ?? '',
      }
      const error = validateFamily(body)
      if (error) return errors.push({ row: index + 1, error })
      try {
        database.transaction(() => insertFamily(database, body, req.user.sub))()
        imported += 1
      } catch (caught) {
        errors.push({ row: index + 1, error: caught.code === 'SQLITE_CONSTRAINT_UNIQUE' ? 'Family code already exists' : caught.message })
      }
    })
    res.json({ imported, errors })
  })

  // Must stay ahead of '/api/families/:id'. Express matches in registration
  // order, so a later registration lets :id capture the literal "metrics",
  // which findFamily coerces to NaN and answers with a 404.
  app.get('/api/families/metrics', currentAuth, (req, res) => {
    const year = getYear(req.query.year)
    if (!year) return res.status(400).json({ error: 'Invalid year' })
    res.json({ metrics: contributionMetricsFor(database, year) })
  })

  const getFamilyDetail = (req, res) => {
    const family = findFamily(database, req.params.id)
    const year = getYear(req.query.year)
    if (!family) return res.status(404).json({ error: 'Family not found' })
    if (!year) return res.status(400).json({ error: 'Invalid year' })
    res.json({ family: familyDetail(database, family, year) })
  }
  app.get(['/api/families/:id', '/api/families/:id/contributions'], currentAuth, getFamilyDetail)

  app.patch('/api/families/:id', currentAuth, requireAdmin, (req, res, next) => {
    const family = findFamily(database, req.params.id)
    if (!family) return res.status(404).json({ error: 'Family not found' })
    const merged = {
      name: req.body?.name ?? family.name,
      frequency: req.body?.frequency ?? family.contribution_frequency,
      amount: req.body?.amount ?? family.contribution_amount,
      startDate: req.body?.startDate ?? family.start_date,
      dueDay: req.body?.dueDay ?? family.due_day,
      active: req.body?.active ?? !!family.active,
    }
    const error = validateFamily(merged)
    if (error) return res.status(400).json({ error })
    const planChanged = merged.frequency !== family.contribution_frequency
      || Number(merged.amount) !== family.contribution_amount
      || Number(merged.dueDay) !== family.due_day
      || merged.startDate !== family.start_date
    const hasPayments = database.prepare(
      'SELECT 1 FROM contribution_payments WHERE family_id=? LIMIT 1',
    ).get(family.id)
    if (planChanged && hasPayments) {
      return res.status(409).json({ error: 'পেমেন্ট রেকর্ড হওয়ার পর চাঁদার পরিকল্পনা বদলানো যাবে না; নতুন পরিকল্পনা তৈরি করুন।' })
    }
    try {
      database.transaction(() => {
        database.prepare(`
          UPDATE families SET code=?,name=?,head_name=?,phone=?,address=?,active=?,contribution_frequency=?,
            contribution_amount=?,due_day=?,start_date=?,notes=?,updated_at=? WHERE id=?
        `).run(
          cleanText(req.body.code ?? family.code, 40), cleanText(merged.name, 160), cleanText(req.body.headName ?? family.head_name, 160),
          cleanText(req.body.phone ?? family.phone, 80), cleanText(req.body.address ?? family.address, 500), merged.active ? 1 : 0,
          merged.frequency, Number(merged.amount), Number(merged.dueDay), merged.startDate,
          cleanText(req.body.notes ?? family.notes, 2000), now(), family.id,
        )
        audit(database, req.user.sub, 'family.update', 'family', family.id, { code: req.body.code ?? family.code })
      })()
      const updated = findFamily(database, family.id)
      res.json({ family: familyDetail(database, updated, getYear(req.query.year) || new Date().getFullYear()) })
    } catch (caught) {
      if (caught.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'Family code already exists' })
      next(caught)
    }
  })

  app.delete('/api/families/:id', currentAuth, requireAdmin, (req, res) => {
    const family = findFamily(database, req.params.id)
    if (!family) return res.status(404).json({ error: 'Family not found' })
    database.transaction(() => {
      database.prepare('UPDATE families SET active=0,updated_at=? WHERE id=?').run(now(), family.id)
      audit(database, req.user.sub, 'family.deactivate', 'family', family.id, { code: family.code })
    })()
    res.json({ ok: true })
  })

  // ---------- Members ----------
  app.post('/api/families/:id/members', currentAuth, requireAdmin, (req, res) => {
    const family = findFamily(database, req.params.id)
    if (!family) return res.status(404).json({ error: 'Family not found' })
    const error = validateMember(req.body)
    if (error) return res.status(400).json({ error })
    let id
    database.transaction(() => {
      const info = database.prepare(`
        INSERT INTO family_members (family_id,name,relationship,phone,active,notes,created_at) VALUES (?,?,?,?,?,?,?)
      `).run(family.id, cleanText(req.body.name, 160), cleanText(req.body.relation ?? req.body.relationship, 100), cleanText(req.body.phone, 80), req.body.active === false ? 0 : 1, cleanText(req.body.notes, 1000), now())
      id = Number(info.lastInsertRowid)
      audit(database, req.user.sub, 'member.create', 'family_member', id, { familyId: family.id })
    })()
    res.status(201).json({ member: memberToApi(database.prepare('SELECT * FROM family_members WHERE id=?').get(id)) })
  })

  app.patch('/api/families/:id/members/:memberId', currentAuth, requireAdmin, (req, res) => {
    const member = database.prepare('SELECT * FROM family_members WHERE id=? AND family_id=?').get(Number(req.params.memberId), Number(req.params.id))
    if (!member) return res.status(404).json({ error: 'Member not found' })
    const error = validateMember(req.body, true)
    if (error) return res.status(400).json({ error })
    database.transaction(() => {
      database.prepare('UPDATE family_members SET name=?,relationship=?,phone=?,active=?,notes=?,updated_at=? WHERE id=?').run(
        cleanText(req.body.name ?? member.name, 160), cleanText(req.body.relation ?? req.body.relationship ?? member.relationship, 100),
        cleanText(req.body.phone ?? member.phone, 80), (req.body.active ?? !!member.active) ? 1 : 0,
        cleanText(req.body.notes ?? member.notes, 1000), now(), member.id,
      )
      audit(database, req.user.sub, 'member.update', 'family_member', member.id, { familyId: member.family_id })
    })()
    res.json({ member: memberToApi(database.prepare('SELECT * FROM family_members WHERE id=?').get(member.id)) })
  })

  app.delete('/api/families/:id/members/:memberId', currentAuth, requireAdmin, (req, res) => {
    const member = database.prepare('SELECT * FROM family_members WHERE id=? AND family_id=?').get(Number(req.params.memberId), Number(req.params.id))
    if (!member) return res.status(404).json({ error: 'Member not found' })
    database.transaction(() => {
      database.prepare('UPDATE family_members SET active=0,updated_at=? WHERE id=?').run(now(), member.id)
      audit(database, req.user.sub, 'member.deactivate', 'family_member', member.id, { familyId: member.family_id })
    })()
    res.json({ ok: true })
  })

  // ---------- Contribution payments ----------
  app.post('/api/families/:id/payments', currentAuth, (req, res, next) => {
    const family = findFamily(database, req.params.id)
    if (!family) return res.status(404).json({ error: 'Family not found' })
    const paymentDate = req.body?.date || req.body?.paymentDate
    const amount = positiveInteger(req.body?.amount)
    const requestKey = cleanText(req.body?.requestId || req.body?.requestKey, 100)
    if (!isDate(paymentDate)) return res.status(400).json({ error: 'A valid payment date is required' })
    if (!amount) return res.status(400).json({ error: 'Payment amount must be a positive whole number' })
    if (requestKey.length < 8) return res.status(400).json({ error: 'A payment request ID is required' })

    const recordPayment = database.transaction(() => {
      const existing = database.prepare('SELECT * FROM contribution_payments WHERE request_key=?').get(requestKey)
      if (existing) {
        if (existing.family_id !== family.id || existing.payment_date !== paymentDate || existing.amount !== amount) {
          throw new Error('Payment request ID was already used for different details')
        }
        return { existing: true, payment: existing }
      }

      const years = new Set((req.body?.allocations || []).map((allocation) => Number(String(allocation.periodKey || allocation.period_key || '').slice(0, 4))))
      const outstanding = new Map()
      for (const year of years) {
        if (!getYear(year)) continue
        for (const period of familyPeriods(database, family, year)) outstanding.set(period.key, period.outstanding)
      }
      const allocations = validatePaymentAllocations(
        amount,
        (req.body?.allocations || []).map((allocation) => ({ period_key: allocation.periodKey || allocation.period_key, amount: allocation.amount })),
        outstanding,
      )
      const paymentId = `pay-${randomUUID()}`
      const transactionId = `t-${randomUUID()}`
      database.prepare(`
        INSERT INTO contribution_payments
          (id,family_id,payment_date,amount,method,reference,note,received_by,request_key,ledger_transaction_id,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)
      `).run(paymentId, family.id, paymentDate, amount, cleanText(req.body.method || 'cash', 60), cleanText(req.body.reference, 160), cleanText(req.body.note, 1000), req.user.sub, requestKey, transactionId, now())
      // Public: the roster already publishes each household's paid total and
      // payment history, and the Accounts totals already count this amount.
      // Keeping the row private made the public ledger fail to add up.
      database.prepare(`
        INSERT INTO transactions
          (id,date,type,category,description,party,amount,created_by,created_at,visibility,source_type,family_id,payment_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
      `).run(transactionId, paymentDate, 'in', 'পারিবারিক চাঁদা', `পারিবারিক চাঁদা - ${family.code}`, family.name, amount, req.user.sub, now(), 'public', 'family_contribution', family.id, paymentId)
      const insertAllocation = database.prepare('INSERT INTO payment_allocations (payment_id,period_key,amount) VALUES (?,?,?)')
      for (const allocation of allocations) insertAllocation.run(paymentId, allocation.period_key, allocation.amount)
      audit(database, req.user.sub, 'payment.create', 'contribution_payment', paymentId, { familyId: family.id, amount, allocations })
      return { existing: false, payment: database.prepare('SELECT * FROM contribution_payments WHERE id=?').get(paymentId) }
    })
    try {
      const result = recordPayment.immediate()
      res.status(result.existing ? 200 : 201).json({ payment: paymentToApi(database, result.payment) })
    } catch (error) {
      if (error instanceof Error && /payment|allocation|period|outstanding/i.test(error.message)) {
        return res.status(400).json({ error: error.message })
      }
      next(error)
    }
  })

  app.delete('/api/payments/:id', currentAuth, requireAdmin, (req, res) => {
    const payment = database.prepare('SELECT * FROM contribution_payments WHERE id=? AND voided_at IS NULL').get(req.params.id)
    if (!payment) return res.status(404).json({ error: 'Payment not found' })
    const reason = cleanText(req.body?.reason, 500) || 'Voided by administrator'
    const voidedAt = now()
    database.transaction(() => {
      database.prepare('UPDATE contribution_payments SET voided_at=?,voided_by=?,void_reason=? WHERE id=?')
        .run(voidedAt, req.user.sub, reason, payment.id)
      database.prepare('UPDATE transactions SET voided_at=?,voided_by=?,void_reason=?,updated_at=? WHERE id=?')
        .run(voidedAt, req.user.sub, reason, voidedAt, payment.ledger_transaction_id)
      audit(database, req.user.sub, 'payment.void', 'contribution_payment', payment.id, { familyId: payment.family_id, amount: payment.amount, reason })
    })()
    res.json({ ok: true })
  })

  // ---------- Reminders and audit ----------
  app.post('/api/families/:id/reminders', currentAuth, (req, res) => {
    const family = findFamily(database, req.params.id)
    if (!family) return res.status(404).json({ error: 'Family not found' })
    const remindedAt = req.body?.remindedAt || now()
    if (Number.isNaN(new Date(remindedAt).getTime())) return res.status(400).json({ error: 'Invalid reminder date' })
    let id
    database.transaction(() => {
      const info = database.prepare('INSERT INTO reminders (family_id,channel,period_key,note,reminded_at,created_by,created_at) VALUES (?,?,?,?,?,?,?)')
        .run(family.id, cleanText(req.body?.channel || 'manual', 60), cleanText(req.body?.periodKey, 20) || null, cleanText(req.body?.note, 1000), new Date(remindedAt).toISOString(), req.user.sub, now())
      id = Number(info.lastInsertRowid)
      audit(database, req.user.sub, 'reminder.create', 'reminder', id, { familyId: family.id })
    })()
    res.status(201).json({ reminder: reminderToApi(database.prepare(`
      SELECT r.*, u.username AS actor_name FROM reminders r LEFT JOIN users u ON u.id=r.created_by WHERE r.id=?
    `).get(id)) })
  })

  app.get('/api/audit-logs', currentAuth, requireAdmin, (req, res) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100))
    const offset = Math.max(0, Number(req.query.offset) || 0)
    const rows = database.prepare(`
      SELECT a.*, u.username AS actor_name FROM audit_logs a
      LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.created_at DESC, a.id DESC LIMIT ? OFFSET ?
    `).all(limit, offset)
    res.json({ entries: rows.map((row) => ({
      id: row.id,
      actorId: row.actor_id,
      actorName: row.actor_name,
      actor: row.actor_name,
      action: row.action,
      entityType: row.entity_type,
      entityId: row.entity_id,
      details: JSON.parse(row.details || '{}'),
      createdAt: row.created_at,
    })) })
  })

  // ---------- Billing document vault ----------
  const billingDocumentRow = (id) => database.prepare(`
    SELECT d.*, u.username AS uploaded_by_name
    FROM billing_documents d LEFT JOIN users u ON u.id=d.uploaded_by
    WHERE d.id=?
  `).get(id)

  app.get('/api/admin/billing-documents', currentAuth, requireAdmin, (_req, res) => {
    const rows = database.prepare(`
      SELECT d.*, u.username AS uploaded_by_name
      FROM billing_documents d LEFT JOIN users u ON u.id=d.uploaded_by
      ORDER BY d.document_date DESC, d.created_at DESC
    `).all()
    res.json({ documents: rows.map(billingDocumentToApi) })
  })

  app.post(
    '/api/admin/billing-documents',
    currentAuth,
    requireAdmin,
    parseBillingDocumentUpload,
    asyncRoute(async (req, res) => {
      const originalName = cleanDocumentName(req.file?.originalname)
      const documentDate = String(req.body?.documentDate || '')
      const note = cleanText(req.body?.note, 2000)
      const mimeType = String(req.file?.mimetype || '').toLowerCase()
      const error = validateBillingDocument({
        name: originalName,
        documentDate,
        mimeType,
        contents: req.file?.buffer,
        isDate,
      })
      if (error) return res.status(400).json({ error })

      const id = randomUUID()
      const storedName = `${id}${extensionForDocument(mimeType)}`
      const filePath = join(billingDocumentsDir, storedName)
      let fileCreated = false
      try {
        await ensureBillingDocumentsDir()
        await writeFile(filePath, req.file.buffer, { flag: 'wx', mode: 0o600 })
        fileCreated = true
        database.transaction(() => {
          database.prepare(`
            INSERT INTO billing_documents
              (id,original_name,stored_name,document_date,note,mime_type,size_bytes,uploaded_by,created_at)
            VALUES (?,?,?,?,?,?,?,?,?)
          `).run(id, originalName, storedName, documentDate, note, mimeType, req.file.size, req.user.sub, now())
          audit(database, req.user.sub, 'billing_document.create', 'billing_document', id, {
            name: originalName, documentDate, sizeBytes: req.file.size,
          })
        })()
      } catch (writeError) {
        if (fileCreated) {
          try { await unlink(filePath) } catch { /* preserve the original failure */ }
        }
        throw writeError
      }
      res.status(201).json({ document: billingDocumentToApi(billingDocumentRow(id)) })
    }),
  )

  app.patch('/api/admin/billing-documents/:id', currentAuth, requireAdmin, (req, res) => {
    const documentDate = String(req.body?.documentDate || '')
    if (!isDate(documentDate)) return res.status(400).json({ error: 'সঠিক তারিখ দিন' })
    const note = cleanText(req.body?.note, 2000)
    const changed = database.transaction(() => {
      const result = database.prepare('UPDATE billing_documents SET document_date=?,note=?,updated_at=? WHERE id=?')
        .run(documentDate, note, now(), req.params.id)
      if (result.changes) audit(database, req.user.sub, 'billing_document.update', 'billing_document', req.params.id, { documentDate })
      return result.changes
    })()
    if (!changed) return res.status(404).json({ error: 'ডকুমেন্ট পাওয়া যায়নি' })
    res.json({ document: billingDocumentToApi(billingDocumentRow(req.params.id)) })
  })

  app.get('/api/admin/billing-documents/:id/file', currentAuth, requireAdmin, (req, res, next) => {
    const document = billingDocumentRow(req.params.id)
    if (!document) return res.status(404).json({ error: 'ডকুমেন্ট পাওয়া যায়নি' })
    const filePath = join(billingDocumentsDir, document.stored_name)
    res.setHeader('Content-Type', document.mime_type)
    res.setHeader('Content-Disposition', attachmentDisposition(document.original_name))
    res.setHeader('Cache-Control', 'private, no-store')
    res.sendFile(filePath, (error) => {
      if (!error) return
      if (error.code === 'ENOENT' && !res.headersSent) {
        res.removeHeader('Content-Type')
        res.removeHeader('Content-Disposition')
        return res.status(404).json({ error: 'সংরক্ষিত ফাইলটি পাওয়া যায়নি' })
      }
      next(error)
    })
  })

  app.delete('/api/admin/billing-documents/:id', currentAuth, requireAdmin, asyncRoute(async (req, res) => {
    const document = billingDocumentRow(req.params.id)
    if (!document) return res.status(404).json({ error: 'ডকুমেন্ট পাওয়া যায়নি' })
    const filePath = join(billingDocumentsDir, document.stored_name)
    const tombstonePath = `${filePath}.deleting-${randomUUID()}`
    let quarantined = false
    try {
      await rename(filePath, tombstonePath)
      quarantined = true
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }

    let deleted = false
    try {
      database.transaction(() => {
        const result = database.prepare('DELETE FROM billing_documents WHERE id=?').run(document.id)
        deleted = result.changes === 1
        if (deleted) audit(database, req.user.sub, 'billing_document.delete', 'billing_document', document.id, {
          name: document.original_name, documentDate: document.document_date,
        })
      })()
    } catch (error) {
      if (quarantined) {
        try { await rename(tombstonePath, filePath) } catch { /* preserve the database failure */ }
      }
      throw error
    }

    if (quarantined) {
      try { await unlink(tombstonePath) } catch (error) {
        if (error.code !== 'ENOENT') console.error('Billing document tombstone cleanup failed')
      }
    }
    if (!deleted) return res.status(404).json({ error: 'ডকুমেন্ট পাওয়া যায়নি' })
    res.json({ ok: true })
  }))

  // ---------- Settings, backup, prayer times ----------
  app.put('/api/admin/finance-settings', currentAuth, requireAdmin, (req, res) => {
    const loanDue = Number(req.body?.loanDue)
    if (!Number.isInteger(loanDue) || loanDue < 0) return res.status(400).json({ error: 'loanDue must be a non-negative whole number' })
    const value = { loanDue }
    database.transaction(() => {
      database.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
        .run('finance_settings', JSON.stringify(value))
      audit(database, req.user.sub, 'finance_settings.update', 'setting', 'finance_settings', value)
    })()
    res.json(value)
  })

  app.get('/api/admin/backup', currentAuth, requireAdmin, requireStepUp, (_req, res) => {
    if (!portableExportKey || portableExportKey.length < 32) {
      return res.status(503).json({ error: 'Portable export pseudonymization is not configured', code: 'PORTABLE_EXPORT_UNAVAILABLE' })
    }
    const settings = database.prepare("SELECT key,value FROM settings WHERE key='finance_settings'").all()
      .map((row) => ({ key: row.key, value: JSON.parse(row.value) }))
    const data = {
      transactions: database.prepare(`SELECT id,date,type,category,amount,visibility,source_type,family_id,payment_id,created_at,updated_at,voided_at FROM transactions`).all()
        .map((row) => ({
          id: exportId('transaction', row.id), date: row.date, type: row.type, category: row.category,
          amount: row.amount, visibility: row.visibility, sourceType: row.source_type,
          familyId: exportId('family', row.family_id), paymentId: exportId('payment', row.payment_id),
          createdAt: row.created_at, updatedAt: row.updated_at, voidedAt: row.voided_at,
        })),
      settings,
      families: database.prepare(`SELECT id,active,contribution_frequency,contribution_amount,due_day,start_date,created_at,updated_at FROM families`).all()
        .map((row) => ({
          id: exportId('family', row.id), active: !!row.active, frequency: row.contribution_frequency,
          amount: row.contribution_amount, dueDay: row.due_day, startDate: row.start_date,
          createdAt: row.created_at, updatedAt: row.updated_at,
        })),
      familyMembers: database.prepare(`SELECT id,family_id,relationship,active,created_at,updated_at FROM family_members`).all()
        .map((row) => {
          const relationship = String(row.relationship || '').trim().toLowerCase()
          return { id: exportId('member', row.id), familyId: exportId('family', row.family_id), relationship: PORTABLE_RELATIONSHIPS.has(relationship) ? relationship : 'other', active: !!row.active, createdAt: row.created_at, updatedAt: row.updated_at }
        }),
      contributionPayments: database.prepare(`SELECT id,family_id,payment_date,amount,method,ledger_transaction_id,created_at,voided_at FROM contribution_payments`).all()
        .map((row) => ({ id: exportId('payment', row.id), familyId: exportId('family', row.family_id), date: row.payment_date, amount: row.amount, method: row.method, ledgerTransactionId: exportId('transaction', row.ledger_transaction_id), createdAt: row.created_at, voidedAt: row.voided_at })),
      paymentAllocations: database.prepare(`SELECT id,payment_id,period_key,amount FROM payment_allocations`).all()
        .map((row) => ({ id: exportId('allocation', row.id), paymentId: exportId('payment', row.payment_id), periodKey: row.period_key, amount: row.amount })),
      reminders: database.prepare(`SELECT id,family_id,channel,period_key,reminded_at,created_at FROM reminders`).all()
        .map((row) => ({ id: exportId('reminder', row.id), familyId: exportId('family', row.family_id), channel: row.channel, periodKey: row.period_key, remindedAt: row.reminded_at, createdAt: row.created_at })),
    }
    audit(database, _req.user.sub, 'portable_export.created', 'export', 'portable-v1', {
      tables: Object.keys(data), redacted: true,
    })
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Disposition', `attachment; filename="masjid-portable-export-${new Date().toISOString().slice(0, 10)}.json"`)
    res.json({ format: 'annur-portable-export/v1', exportedAt: now(), redacted: true, data })
  })

  app.get('/api/admin/backup/status', currentAuth, requireAdmin, requireStepUp, (_req, res) => {
    const latest = database.prepare(`
      SELECT run_id,backup_day,stage,started_at,updated_at,committed_at,error_code
      FROM backup_runs ORDER BY started_at DESC LIMIT 1
    `).get() ?? null
    res.json({ latest })
  })

  app.post('/api/admin/backup/trigger', currentAuth, requireAdmin, requireStepUp, asyncRoute(async (req, res) => {
    if (typeof options.backupTrigger !== 'function') return res.status(503).json({ error: 'Backup trigger is not configured', code: 'BACKUP_TRIGGER_UNAVAILABLE' })
    const result = await options.backupTrigger({ actorId: req.user.sub })
    audit(database, req.user.sub, 'backup.triggered', 'backup', result?.runId || 'manual')
    res.status(202).json({ accepted: true, runId: result?.runId ?? null })
  }))

  app.get('/api/prayer-times', (_req, res) => {
    const row = database.prepare("SELECT value FROM settings WHERE key='prayer_times'").get()
    res.json(row ? JSON.parse(row.value) : { prayers: [], jumuah: '' })
  })

  app.put('/api/prayer-times', currentAuth, (req, res) => {
    const { prayers, jumuah } = req.body || {}
    if (!Array.isArray(prayers)) return res.status(400).json({ error: 'নামাজের তালিকা প্রয়োজন' })
    const clean = {
      prayers: prayers.map((prayer) => ({
        name: String(prayer.name || ''), ar: String(prayer.ar || ''), period: String(prayer.period || ''),
        time: String(prayer.time || ''), note: String(prayer.note || ''),
      })),
      jumuah: String(jumuah || ''),
    }
    database.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
      .run('prayer_times', JSON.stringify(clean))
    res.json(clean)
  })

  app.use(express.static(DIST_DIR, { setHeaders: staticCacheHeaders }))
  app.get(/^(?!\/api).*/, (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache, must-revalidate')
    res.sendFile(join(DIST_DIR, 'index.html'))
  })
  app.use((error, _req, res, _next) => {
    const status = Number.isInteger(error?.status) && error.status >= 400 && error.status < 500 ? error.status : 500
    if (status === 500) console.error(error)
    res.status(status).json({ error: status === 413 ? 'Request body is too large' : 'Internal server error' })
  })
  return app
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
const runtimeDatabase = isMain ? openApplicationDatabase() : null
const runtimeAlerts = isMain ? createRuntimeAlerts(process.env) : null
export const app = isMain ? createApp(runtimeDatabase, {
  externalAlerts: runtimeAlerts,
  onSecurityAlertError: (error) => console.error('Security notification failed', error),
}) : null

if (isMain) {
  const PORT = process.env.PORT || 3001
  const alerts = runtimeAlerts
  let backupScheduler = null
  if (process.env.BACKUP_ENABLED === 'true') {
    for (const name of ['BACKUP_KMS_KEY_ID', 'BACKUP_S3_KMS_KEY_ID', 'BACKUP_S3_BUCKET']) {
      if (!process.env[name]) throw new Error(`${name} is required when BACKUP_ENABLED=true`)
    }
    const backupCredentials = purposeCredentials(process.env, 'BACKUP')
    const kmsClient = new KMSClient({ credentials: backupCredentials })
    const s3Client = new S3Client({ credentials: backupCredentials })
    backupScheduler = createBackupScheduler({
      database: runtimeDatabase,
      ownerId: `app-${randomUUID()}`,
      intervalMs: Number(process.env.BACKUP_SCHEDULER_INTERVAL_MS) || 60 * 60_000,
      runBackup: (lease) => runBackupPipeline({
        database: runtimeDatabase,
        lease,
        kmsClient,
        s3Client,
        kmsKeyId: process.env.BACKUP_KMS_KEY_ID,
        s3KmsKeyId: process.env.BACKUP_S3_KMS_KEY_ID,
        bucket: process.env.BACKUP_S3_BUCKET,
        tempRoot: process.env.BACKUP_TEMP_ROOT,
        leaseMs: Number(process.env.BACKUP_LEASE_MS) || 15 * 60_000,
        alerts,
        metricDimensions: [{ Name: 'Environment', Value: 'production' }],
        onAlertError: (error) => console.error('Backup notification failed', sanitizeBackupError(error)),
      }),
      onError: (error) => console.error('Scheduled backup failed', sanitizeBackupError(error)),
    })
    backupScheduler.start()
  }

  const server = app.listen(PORT, () => console.log(`API listening on http://localhost:${PORT}`))
  const litestreamMonitor = process.env.NODE_ENV === 'production' && process.env.LITESTREAM_MONITOR_ENABLED !== 'false'
    ? startLitestreamMonitor({
        databasePath: resolveDatabasePath(),
        metricsUrl: process.env.LITESTREAM_METRICS_URL,
        maxLagSeconds: Number(process.env.LITESTREAM_MAX_LAG_SECONDS) || 300,
        intervalMs: Number(process.env.LITESTREAM_MONITOR_INTERVAL_MS) || 60_000,
        alerts,
        onAlertError: (error) => console.error('Litestream notification failed', sanitizeBackupError(error)),
      })
    : null
  const shutdown = () => {
    backupScheduler?.stop()
    litestreamMonitor?.stop()
    server.close(() => {
      runtimeDatabase.close()
      process.exitCode = 0
    })
  }
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)
}
