import { createHash, randomBytes } from 'node:crypto'

function normalize(code) { return String(code || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase() }
export function recoveryCodeHash(code) { return createHash('sha256').update(`recovery:v1:${normalize(code)}`).digest('hex') }

export function generateRecoveryCodes(count = 10) {
  return Array.from({ length: count }, () => {
    const raw = randomBytes(10).toString('hex').toUpperCase()
    return `${raw.slice(0, 5)}-${raw.slice(5, 10)}-${raw.slice(10, 15)}-${raw.slice(15, 20)}`
  })
}

export function storeRecoveryCodes(database, userId, factorId, codes, now = new Date().toISOString()) {
  const insert = database.prepare('INSERT INTO mfa_recovery_codes (user_id,factor_id,code_hash,created_at) VALUES (?,?,?,?)')
  for (const code of codes) insert.run(userId, factorId, recoveryCodeHash(code), now)
}

export function consumeRecoveryCode(database, userId, factorId, code, now = new Date().toISOString()) {
  const row = database.prepare('SELECT id FROM mfa_recovery_codes WHERE user_id=? AND factor_id=? AND code_hash=? AND used_at IS NULL')
    .get(userId, factorId, recoveryCodeHash(code))
  if (!row) return false
  return database.prepare('UPDATE mfa_recovery_codes SET used_at=? WHERE id=? AND used_at IS NULL').run(now, row.id).changes === 1
}

