import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'

const DEFAULT_IDLE_TTL_MS = 30 * 60_000
const DEFAULT_ABSOLUTE_TTL_MS = 12 * 60 * 60_000
const DEFAULT_TOUCH_INTERVAL_MS = 60_000

export function digest(value) {
  return createHash('sha256').update(value).digest('hex')
}

function seconds(value, fallback) {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed * 1000 : fallback
}

export function sessionConfig(env = process.env) {
  const production = env.NODE_ENV === 'production'
  const csrfSecret = env.SESSION_CSRF_SECRET || (production ? '' : 'development-csrf-secret-change-before-production')
  if (csrfSecret.length < 32) throw new Error('SESSION_CSRF_SECRET must contain at least 32 characters')
  const idleTtlMs = seconds(env.SESSION_IDLE_TTL_SECONDS, DEFAULT_IDLE_TTL_MS)
  return {
    production,
    csrfSecret,
    cookieName: production ? '__Host-annur_session' : 'annur_session',
    idleTtlMs,
    absoluteTtlMs: seconds(env.SESSION_ABSOLUTE_TTL_SECONDS, DEFAULT_ABSOLUTE_TTL_MS),
    touchIntervalMs: Math.min(seconds(env.SESSION_TOUCH_INTERVAL_SECONDS, DEFAULT_TOUCH_INTERVAL_MS), idleTtlMs / 2),
    acceptLegacyBearer: production
      ? env.AUTH_ACCEPT_LEGACY_BEARER === 'true'
      : env.AUTH_ACCEPT_LEGACY_BEARER !== 'false',
  }
}

export function cookieOptions(config) {
  return { httpOnly: true, secure: config.production, sameSite: 'strict', path: '/' }
}

export function parseCookies(header = '') {
  const result = {}
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index < 1) continue
    try {
      result[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim())
    } catch {
      // Malformed values are not credentials.
    }
  }
  return result
}

function csrfFor(tokenHash, config) {
  return createHmac('sha256', config.csrfSecret).update(`csrf:v1:${tokenHash}`).digest('base64url')
}

export function createSession(database, user, config, options = {}) {
  const normalized = typeof options === 'number' ? { nowMs: options } : options
  const nowMs = normalized.nowMs ?? Date.now()
  const token = randomBytes(32).toString('base64url')
  const tokenHash = digest(token)
  const csrfToken = csrfFor(tokenHash, config)
  const createdAt = new Date(nowMs).toISOString()
  const session = {
    id: randomUUID(), token, csrfToken,
    idleExpiresAt: new Date(nowMs + config.idleTtlMs).toISOString(),
    absoluteExpiresAt: new Date(nowMs + config.absoluteTtlMs).toISOString(),
  }
  database.prepare(`
    INSERT INTO sessions
      (id,token_hash,csrf_hash,user_id,auth_epoch,created_at,last_seen_at,idle_expires_at,absolute_expires_at,mfa_verified_at,step_up_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)
  `).run(
    session.id, tokenHash, digest(csrfToken), user.id, Number(user.auth_epoch || 0), createdAt, createdAt,
    session.idleExpiresAt, session.absoluteExpiresAt,
    normalized.mfaVerifiedAt ?? null, normalized.stepUpAt ?? null,
  )
  return session
}

export function revokeSession(database, id, reason = 'revoked', nowMs = Date.now()) {
  if (!id) return 0
  return database.prepare(`
    UPDATE sessions SET revoked_at=COALESCE(revoked_at,?), revoked_reason=COALESCE(revoked_reason,?) WHERE id=?
  `).run(new Date(nowMs).toISOString(), reason, id).changes
}

export function revokeUserSessions(database, userId, reason, options = {}) {
  const now = new Date(options.nowMs ?? Date.now()).toISOString()
  if (options.incrementEpoch !== false) database.prepare('UPDATE users SET auth_epoch=auth_epoch+1 WHERE id=?').run(userId)
  return database.prepare(`
    UPDATE sessions SET revoked_at=COALESCE(revoked_at,?), revoked_reason=COALESCE(revoked_reason,?)
    WHERE user_id=? AND revoked_at IS NULL
  `).run(now, reason, userId).changes
}

export function loadSession(database, token, config, nowMs = Date.now()) {
  if (!token) return null
  const row = database.prepare(`
    SELECT s.*,u.username,u.role,u.active,u.created_at AS user_created_at,u.auth_epoch AS user_auth_epoch
    FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?
  `).get(digest(token))
  if (!row) return null
  const expired = Date.parse(row.idle_expires_at) <= nowMs || Date.parse(row.absolute_expires_at) <= nowMs
  const stale = Number(row.auth_epoch) !== Number(row.user_auth_epoch)
  if (row.revoked_at || expired || stale || !row.active) {
    revokeSession(database, row.id, expired ? 'expired' : stale ? 'auth_epoch_changed' : !row.active ? 'account_inactive' : 'revoked', nowMs)
    return null
  }
  if (nowMs - Date.parse(row.last_seen_at) >= config.touchIntervalMs) {
    const now = new Date(nowMs).toISOString()
    const idle = new Date(Math.min(nowMs + config.idleTtlMs, Date.parse(row.absolute_expires_at))).toISOString()
    database.prepare('UPDATE sessions SET last_seen_at=?,idle_expires_at=? WHERE id=?').run(now, idle, row.id)
  }
  const csrfToken = csrfFor(row.token_hash, config)
  if (digest(csrfToken) !== row.csrf_hash) {
    revokeSession(database, row.id, 'csrf_secret_rotated', nowMs)
    return null
  }
  return {
    id: row.id,
    csrfToken,
    csrfHash: row.csrf_hash,
    mfaVerifiedAt: row.mfa_verified_at,
    stepUpAt: row.step_up_at,
    user: {
      id: row.user_id, username: row.username, role: row.role, active: !!row.active,
      created_at: row.user_created_at, auth_epoch: row.user_auth_epoch,
    },
  }
}

export function validCsrf(session, supplied) {
  if (!session || typeof supplied !== 'string') return false
  const actual = Buffer.from(digest(supplied), 'hex')
  const expected = Buffer.from(session.csrfHash, 'hex')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}
