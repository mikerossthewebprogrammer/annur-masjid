import { isIP } from 'node:net'

const DEFAULTS = Object.freeze({
  limit: 20,
  windowMs: 15 * 60_000,
  blockMs: 15 * 60_000,
  retentionMs: 30 * 24 * 60 * 60_000,
})
const lastCleanupByDatabase = new WeakMap()

function parseIpv4(value) {
  const parts = value.split('.').map(Number)
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null
  return parts
}

function expandIpv6(value) {
  const address = value.split('%')[0].toLowerCase()
  const halves = address.split('::')
  if (halves.length > 2) return null
  const parseHalf = (half) => {
    if (!half) return []
    const groups = half.split(':')
    const tail = groups.at(-1)
    if (tail?.includes('.')) {
      const ipv4 = parseIpv4(tail)
      if (!ipv4) return null
      groups.splice(-1, 1, ((ipv4[0] << 8) | ipv4[1]).toString(16), ((ipv4[2] << 8) | ipv4[3]).toString(16))
    }
    const parsed = groups.map((group) => Number.parseInt(group, 16))
    return parsed.some((group) => !Number.isInteger(group) || group < 0 || group > 0xffff) ? null : parsed
  }
  const left = parseHalf(halves[0])
  const right = parseHalf(halves[1] || '')
  if (!left || !right) return null
  const missing = 8 - left.length - right.length
  if ((halves.length === 1 && missing !== 0) || missing < 0) return null
  return [...left, ...Array(missing).fill(0), ...right]
}

export function clientRateLimitKeys(rawAddress) {
  let address = String(rawAddress || '').replace(/^\[|\]$/g, '')
  if (address.startsWith('::ffff:') && isIP(address.slice(7)) === 4) address = address.slice(7)
  if (isIP(address) === 4) {
    const parts = parseIpv4(address)
    return [`ip:${address}`, `subnet:${parts[0]}.${parts[1]}.${parts[2]}.0/24`]
  }
  if (isIP(address) === 6) {
    const groups = expandIpv6(address)
    if (groups) {
      const exact = groups.map((group) => group.toString(16)).join(':')
      const subnet = `${groups[0].toString(16)}:${groups[1].toString(16)}:${groups[2].toString(16)}:${(groups[3] & 0xff00).toString(16)}::/56`
      return [`ip:${exact}`, `subnet:${subnet}`]
    }
  }
  return ['ip:unknown']
}

export function configuredProxyHops(env = process.env) {
  const configured = env.TRUST_PROXY_HOPS
  if (configured == null || configured === '') {
    return env.RAILWAY_ENVIRONMENT_ID || env.RAILWAY_PROJECT_ID ? 1 : 0
  }
  const hops = Number(configured)
  if (!Number.isInteger(hops) || hops < 0 || hops > 3) {
    throw new Error('TRUST_PROXY_HOPS must be an integer between 0 and 3')
  }
  return hops
}

export function configureTrustProxy(app, env = process.env) {
  const hops = configuredProxyHops(env)
  app.set('trust proxy', hops === 0 ? false : hops)
  return hops
}

export function consumeLoginRateLimit(database, keys, overrides = {}) {
  const options = { ...DEFAULTS, ...overrides }
  const nowMs = overrides.nowMs ?? Date.now()
  const now = new Date(nowMs).toISOString()
  const consume = database.transaction(() => {
    const cleanupIntervalMs = Math.min(options.retentionMs, 60 * 60_000)
    if (nowMs - (lastCleanupByDatabase.get(database) ?? 0) >= cleanupIntervalMs) {
      database.prepare('DELETE FROM login_rate_limits WHERE updated_at < ?')
        .run(new Date(nowMs - options.retentionMs).toISOString())
      lastCleanupByDatabase.set(database, nowMs)
    }
    let blocked = false
    for (const key of new Set(keys)) {
      const existing = database.prepare('SELECT * FROM login_rate_limits WHERE key=?').get(key)
      const windowStarted = Date.parse(existing?.window_started_at || '')
      const reset = !Number.isFinite(windowStarted) || nowMs - windowStarted >= options.windowMs
      const count = reset ? 1 : Number(existing.attempt_count || 0) + 1
      const activeBlock = !reset && Date.parse(existing?.blocked_until || '') > nowMs
      const shouldBlock = activeBlock || count > options.limit
      const blockedUntil = shouldBlock
        ? (activeBlock ? existing.blocked_until : new Date(nowMs + options.blockMs).toISOString())
        : null
      database.prepare(`
        INSERT INTO login_rate_limits (key,window_started_at,attempt_count,blocked_until,updated_at)
        VALUES (?,?,?,?,?)
        ON CONFLICT(key) DO UPDATE SET
          window_started_at=excluded.window_started_at,
          attempt_count=excluded.attempt_count,
          blocked_until=excluded.blocked_until,
          updated_at=excluded.updated_at
      `).run(key, reset ? now : existing.window_started_at, count, blockedUntil, now)
      blocked ||= shouldBlock
    }
    return { allowed: !blocked }
  })
  return consume()
}
