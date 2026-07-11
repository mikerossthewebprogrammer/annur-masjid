export function stepUpConfig(env = process.env, mfaMode = 'off') {
  const seconds = Number(env.STEP_UP_TTL_SECONDS || 600)
  return {
    ttlMs: Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 600_000,
    enforced: mfaMode !== 'off' && (env.NODE_ENV === 'production' || env.MFA_STEP_UP_ENFORCED === 'true'),
  }
}

export function hasRecentStepUp(req, config, nowMs = Date.now()) {
  return req.authType === 'session' && Date.parse(req.session?.stepUpAt || '') > nowMs - config.ttlMs
}

export function requireRecentStepUp(config) {
  return (req, res, next) => {
    if (!config.enforced || req.user?.role !== 'admin') return next()
    if (!hasRecentStepUp(req, config)) return res.status(403).json({ error: 'আবার পরিচয় যাচাই করুন', code: 'STEP_UP_REQUIRED' })
    next()
  }
}
