import jwt from 'jsonwebtoken'

import {
  cookieOptions,
  createSession,
  loadSession,
  parseCookies,
  revokeSession,
  sessionConfig,
  validCsrf,
} from './security/sessions.js'

const DEVELOPMENT_SECRET = 'dev-secret-change-me'
const TOKEN_TTL = '12h'
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

export function signToken(user, secret = process.env.JWT_SECRET || DEVELOPMENT_SECRET) {
  return jwt.sign({
    sub: user.id,
    username: user.username,
    role: user.role,
    authEpoch: Number(user.auth_epoch || 0),
  }, secret, { expiresIn: TOKEN_TTL })
}

function allowedOrigins(env) {
  const configured = [env.APP_ORIGIN, ...(env.ALLOWED_ORIGINS || '').split(',')]
    .map((origin) => origin?.trim().replace(/\/$/, ''))
    .filter(Boolean)
  if (env.NODE_ENV !== 'production') configured.push('http://localhost:5173', 'http://127.0.0.1:5173')
  if (env.NODE_ENV === 'production' && configured.length === 0) {
    throw new Error('APP_ORIGIN or ALLOWED_ORIGINS is required in production')
  }
  for (const origin of configured) {
    let parsed
    try { parsed = new URL(origin) } catch { throw new Error(`Invalid allowed origin: ${origin}`) }
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== origin || parsed.username || parsed.password) {
      throw new Error(`Invalid allowed origin: ${origin}`)
    }
    if (env.NODE_ENV === 'production' && parsed.protocol !== 'https:') throw new Error('Production allowed origins must use HTTPS')
  }
  return new Set(configured)
}

export function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    active: !!user.active,
    created_at: user.created_at,
  }
}

function upgradeRequired(res) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Clear-Site-Data', '"cache", "storage"')
  return res.status(426).json({
    error: 'অ্যাপটি আপডেট করে আবার চেষ্টা করুন',
    code: 'CLIENT_UPGRADE_REQUIRED',
  })
}

export function createAuthBoundary(database, options = {}) {
  const env = options.env ?? process.env
  const config = sessionConfig(env)
  const origins = allowedOrigins(env)
  const legacySecret = env.JWT_SECRET || DEVELOPMENT_SECRET
  if (config.production && config.acceptLegacyBearer && (!env.JWT_SECRET || env.JWT_SECRET.length < 32 || env.JWT_SECRET === DEVELOPMENT_SECRET)) {
    throw new Error('A strong explicit JWT_SECRET is required while production legacy bearer acceptance is enabled')
  }

  const loadAuthentication = (req, res, next) => {
    req.user = null
    req.session = null
    req.presentedSession = null
    req.authType = null
    const header = req.headers.authorization || ''
    const bearer = header.startsWith('Bearer ') ? header.slice(7) : null
    if (bearer && !config.acceptLegacyBearer) return upgradeRequired(res)
    const token = parseCookies(req.headers.cookie)[config.cookieName]
    const cookieSession = loadSession(database, token, config)
    if (bearer) {
      try {
        const payload = jwt.verify(bearer, legacySecret)
        const user = database.prepare('SELECT * FROM users WHERE id=?').get(payload.sub)
        if (user?.active && Number(payload.authEpoch || 0) === Number(user.auth_epoch || 0)) {
          req.presentedSession = cookieSession
          req.user = { ...publicUser(user), sub: user.id }
          req.authType = 'bearer'
          return next()
        }
      } catch {
        // Fall through to a valid session cookie when present.
      }
    }
    if (cookieSession) {
      req.session = cookieSession
      req.presentedSession = cookieSession
      req.user = { ...publicUser(cookieSession.user), sub: cookieSession.user.id }
      req.authType = 'session'
    } else if (token) {
      res.clearCookie(config.cookieName, cookieOptions(config))
    }
    next()
  }

  const requestBoundary = (req, res, next) => {
    if (SAFE_METHODS.has(req.method)) return next()
    const origin = req.headers.origin?.replace(/\/$/, '')
    const fetchSite = req.headers['sec-fetch-site']
    if (!origin) return res.status(403).json({ error: 'অননুমোদিত অনুরোধ', code: 'ORIGIN_REQUIRED' })
    if (!origins.has(origin)) {
      return res.status(403).json({ error: 'অননুমোদিত অনুরোধ', code: 'ORIGIN_INVALID' })
    }
    if (!fetchSite) return res.status(403).json({ error: 'অননুমোদিত অনুরোধ', code: 'FETCH_METADATA_REQUIRED' })
    if (!['same-origin', 'same-site'].includes(fetchSite)) {
      return res.status(403).json({ error: 'অননুমোদিত অনুরোধ', code: 'FETCH_METADATA_INVALID' })
    }
    if (req.path === '/api/auth/login') return next()
    if (req.authType !== 'session') return next()
    if (req.headers['x-client-auth-version'] !== '2') return upgradeRequired(res)
    if (!validCsrf(req.session, req.headers['x-csrf-token'])) {
      return res.status(403).json({ error: 'নিরাপত্তা প্রমাণটি মেয়াদোত্তীর্ণ', code: 'CSRF_INVALID' })
    }
    next()
  }

  const requireAuth = (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'অনুমোদন প্রয়োজন' })
    next()
  }

  const requireSession = (req, res, next) => {
    if (req.authType !== 'session') return res.status(401).json({ error: 'কুকি সেশন প্রয়োজন' })
    next()
  }

  const createSessionRecord = (req, user, assurance = {}) => database.transaction(() => {
      if (req.presentedSession?.id) revokeSession(database, req.presentedSession.id, 'rotated_on_login')
      return createSession(database, user, config, assurance)
    })()

  const attachSession = (res, issued) => {
    res.cookie(config.cookieName, issued.token, { ...cookieOptions(config), maxAge: config.absoluteTtlMs })
    return issued
  }

  const issueSession = (req, res, user, assurance = {}) => attachSession(res, createSessionRecord(req, user, assurance))

  const clearSession = (req, res, reason = 'logout') => {
    if (req.presentedSession?.id) revokeSession(database, req.presentedSession.id, reason)
    res.clearCookie(config.cookieName, cookieOptions(config))
  }

  return {
    config,
    origins,
    loadAuthentication,
    requestBoundary,
    requireAuth,
    requireSession,
    createSessionRecord,
    attachSession,
    issueSession,
    clearSession,
  }
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'শুধুমাত্র অ্যাডমিন' })
  next()
}
