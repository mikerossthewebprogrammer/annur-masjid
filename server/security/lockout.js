const DEFAULTS = Object.freeze({
  threshold: 5,
  initialLockMs: 30_000,
  maximumLockMs: 15 * 60_000,
})

function timestamp(value) {
  const parsed = Date.parse(value || '')
  return Number.isFinite(parsed) ? parsed : 0
}

export function isAccountLocked(user, nowMs = Date.now()) {
  return timestamp(user?.locked_until) > nowMs
}

function lockDuration(attempts, options) {
  if (attempts < options.threshold) return 0
  const exponent = Math.min(attempts - options.threshold, 20)
  return Math.min(options.initialLockMs * (2 ** exponent), options.maximumLockMs)
}

export function finalizeLoginAttempt(database, input, overrides = {}) {
  const options = { ...DEFAULTS, ...overrides }
  const nowMs = input.nowMs ?? Date.now()
  const now = new Date(nowMs).toISOString()
  const finalize = database.transaction(() => {
    const user = database.prepare('SELECT * FROM users WHERE id=?').get(input.userId)
    if (!user || user.password_hash !== input.expectedHash || !user.active) {
      return { authenticated: false, reason: 'invalid' }
    }
    if (isAccountLocked(user, nowMs)) return { authenticated: false, reason: 'locked' }

    if (input.passwordValid) {
      const replacement = input.replacementHash || user.password_hash
      const result = database.prepare(`
        UPDATE users
        SET password_hash=?, failed_login_attempts=0, locked_until=NULL, last_failed_login_at=NULL
        WHERE id=? AND password_hash=?
      `).run(replacement, user.id, input.expectedHash)
      if (result.changes !== 1) return { authenticated: false, reason: 'stale' }
      return {
        authenticated: true,
        user: database.prepare('SELECT * FROM users WHERE id=?').get(user.id),
      }
    }

    const attempts = Number(user.failed_login_attempts || 0) + 1
    const duration = lockDuration(attempts, options)
    const lockedUntil = duration ? new Date(nowMs + duration).toISOString() : null
    database.prepare(`
      UPDATE users
      SET failed_login_attempts=?, locked_until=?, last_failed_login_at=?
      WHERE id=?
    `).run(attempts, lockedUntil, now, user.id)
    return { authenticated: false, reason: duration ? 'locked' : 'invalid' }
  })
  return finalize()
}
