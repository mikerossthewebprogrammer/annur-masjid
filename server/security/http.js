import express from 'express'
import helmet from 'helmet'

const SENSITIVE_API = /^\/api\/(?:auth(?:\/|$)|security(?:\/|$)|users(?:\/|$)|admin(?:\/|$)|transactions(?:\/|$)|finance-summary(?:\/|$)|overview(?:\/|$)|families(?:\/|$)|payments(?:\/|$)|audit-logs(?:\/|$))/
const SAFE_CSP_TOKEN = /^[a-zA-Z0-9_-]{1,80}$/

function cspMode(env) {
  const mode = env.CSP_MODE || (env.NODE_ENV === 'production' ? 'report-only' : 'off')
  if (!['off', 'report-only', 'enforce'].includes(mode)) throw new Error('CSP_MODE must be off, report-only, or enforce')
  return mode
}

export function contentSecurityPolicy(env = process.env) {
  const directives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "frame-src 'none'",
    "form-action 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://server.arcgisonline.com",
    "connect-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
    "media-src 'self' blob:",
    'report-uri /api/security/csp-report',
  ]
  if (env.NODE_ENV === 'production' && env.HTTPS_ENFORCED === 'true') directives.push('upgrade-insecure-requests')
  return directives.join('; ')
}

function sensitiveResponse(req) {
  return SENSITIVE_API.test(req.path) || (req.path === '/api/prayer-times' && req.method !== 'GET')
}

export function installHttpSecurity(app, options = {}) {
  const env = options.env ?? process.env
  const mode = cspMode(env)
  const productionHttps = env.NODE_ENV === 'production' && env.HTTPS_ENFORCED === 'true'
  app.disable('x-powered-by')
  app.use(helmet({
    contentSecurityPolicy: false,
    strictTransportSecurity: false,
    crossOriginEmbedderPolicy: false,
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'no-referrer' },
  }))
  app.use((req, res, next) => {
    if (productionHttps && !req.secure) {
      res.setHeader('Cache-Control', 'no-store')
      return res.status(400).json({ error: 'HTTPS is required', code: 'HTTPS_REQUIRED' })
    }
    if (productionHttps) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
    if (mode !== 'off') {
      res.setHeader(
        mode === 'enforce' ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only',
        contentSecurityPolicy(env),
      )
    }
    if (sensitiveResponse(req)) {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('Pragma', 'no-cache')
      res.setHeader('Expires', '0')
    }
    next()
  })
}

function safeOrigin(value) {
  if (['inline', 'eval', 'data', 'blob', 'self'].includes(value)) return value
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) ? url.origin : 'other'
  } catch {
    return 'other'
  }
}

export function sanitizeCspReport(body) {
  const report = Array.isArray(body) ? body[0]?.body : body?.['csp-report'] ?? body?.body ?? body
  const directive = String(report?.['effective-directive'] ?? report?.effectiveDirective ?? report?.['violated-directive'] ?? '')
  return {
    directive: SAFE_CSP_TOKEN.test(directive) ? directive : 'unknown',
    blockedSource: safeOrigin(String(report?.['blocked-uri'] ?? report?.blockedURL ?? 'other')),
    documentOrigin: safeOrigin(String(report?.['document-uri'] ?? report?.documentURL ?? 'other')),
    disposition: report?.disposition === 'enforce' ? 'enforce' : 'report',
  }
}

export const cspReportParser = express.json({
  limit: '32kb',
  type: ['application/csp-report', 'application/reports+json', 'application/json'],
})

export function requireCspReportContentType(req, res, next) {
  if (!req.is(['application/csp-report', 'application/reports+json', 'application/json'])) {
    return res.status(415).end()
  }
  next()
}

export function createCspReportRateLimiter(options = {}) {
  const limit = Number(options.limit ?? 20)
  const windowMs = Number(options.windowMs ?? 60_000)
  const maxKeys = Number(options.maxKeys ?? 1000)
  if (![limit, windowMs, maxKeys].every((value) => Number.isSafeInteger(value) && value > 0)) {
    throw new Error('CSP report rate-limit configuration is invalid')
  }
  const entries = new Map()
  return (req, res, next) => {
    const now = Date.now()
    const key = String(req.ip || 'unknown').slice(0, 80)
    let entry = entries.get(key)
    if (!entry || entry.resetAt <= now) {
      if (entries.size >= maxKeys) {
        for (const [candidate, value] of entries) {
          if (value.resetAt <= now) entries.delete(candidate)
        }
      }
      if (!entries.has(key) && entries.size >= maxKeys) return res.status(429).end()
      entry = { count: 0, resetAt: now + windowMs }
      entries.set(key, entry)
    }
    entry.count += 1
    if (entry.count > limit) return res.status(429).end()
    next()
  }
}

export function staticCacheHeaders(res, filePath) {
  const normalized = filePath.replaceAll('\\', '/')
  if (normalized.endsWith('/sw.js') || normalized.endsWith('/registerSW.js')) {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')
  } else if (/\/assets\/[^/]+-[A-Za-z0-9_-]+\.(?:js|css)$/.test(normalized) || /\/workbox-[A-Za-z0-9_-]+\.js$/.test(normalized)) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
  } else if (normalized.endsWith('/manifest.webmanifest')) {
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate')
  } else if (normalized.endsWith('.html')) {
    res.setHeader('Cache-Control', 'no-cache, must-revalidate')
  } else if (/\.(?:woff2?|ttf)$/.test(normalized)) {
    res.setHeader('Cache-Control', 'public, max-age=604800')
  } else {
    res.setHeader('Cache-Control', 'public, max-age=86400')
  }
}
