import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function base32Encode(buffer) {
  let bits = 0; let value = 0; let output = ''
  for (const byte of buffer) {
    value = (value << 8) | byte; bits += 8
    while (bits >= 5) { output += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5 }
  }
  if (bits) output += ALPHABET[(value << (5 - bits)) & 31]
  return output
}

function base32Decode(input) {
  let bits = 0; let value = 0; const bytes = []
  for (const char of input.replace(/=|\s|-/g, '').toUpperCase()) {
    const index = ALPHABET.indexOf(char)
    if (index < 0) throw new Error('Invalid base32 secret')
    value = (value << 5) | index; bits += 5
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8 }
  }
  return Buffer.from(bytes)
}

export function mfaConfig(env = process.env) {
  const mode = ['off', 'grace', 'required'].includes(env.MFA_ENFORCEMENT_MODE) ? env.MFA_ENFORCEMENT_MODE : 'off'
  let keyring
  let activeVersion
  if (env.MFA_KEYRING_JSON) {
    const parsed = JSON.parse(env.MFA_KEYRING_JSON)
    keyring = new Map(Object.entries(parsed).map(([version, encoded]) => [version, Buffer.from(encoded, 'base64')]))
    activeVersion = env.MFA_ACTIVE_KEY_VERSION
  } else if (env.NODE_ENV !== 'production') {
    keyring = new Map([['dev-v1', Buffer.alloc(32, 7)]])
    activeVersion = 'dev-v1'
  } else if (mode === 'off') {
    keyring = new Map()
    activeVersion = null
  } else {
    throw new Error('MFA_KEYRING_JSON and MFA_ACTIVE_KEY_VERSION are required when production MFA is enabled')
  }
  if ((mode !== 'off' || keyring.size > 0) && (!activeVersion || keyring.get(activeVersion)?.length !== 32 || [...keyring.values()].some((key) => key.length !== 32))) {
    throw new Error('MFA keyring must contain 32-byte base64 keys and a valid active version')
  }
  return { mode, keyring, activeVersion, available: keyring.size > 0, issuer: env.MFA_ISSUER || 'Sarkarbari Masjid' }
}

export function mfaRolloutState(database, requestedMode) {
  const activeAdmins = database.prepare("SELECT COUNT(*) AS count FROM users WHERE role='admin' AND active=1").get().count
  const readyAdmins = database.prepare(`
    SELECT COUNT(DISTINCT u.id) AS count
    FROM users u JOIN mfa_factors f ON f.user_id=u.id
    WHERE u.role='admin' AND u.active=1 AND f.status='verified' AND f.recovery_acknowledged_at IS NOT NULL
  `).get().count
  const effectiveMode = requestedMode === 'required' && readyAdmins < 2 ? 'grace' : requestedMode
  return { requestedMode, effectiveMode, activeAdmins, readyAdmins, minimumReadyAdmins: 2 }
}

function aad(userId, factorId) { return Buffer.from(`mfa:v1:user:${userId}:factor:${factorId}`) }

export function encryptTotpSecret(secret, userId, factorId, config) {
  if (!config.available) throw new Error('MFA encryption is not configured')
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', config.keyring.get(config.activeVersion), iv)
  cipher.setAAD(aad(userId, factorId))
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()])
  return { keyVersion: config.activeVersion, ciphertext: ciphertext.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64') }
}

export function decryptTotpSecret(factor, config) {
  const key = config.keyring.get(factor.key_version)
  if (!key) throw new Error(`Missing MFA key version: ${factor.key_version}`)
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(factor.secret_iv, 'base64'))
  decipher.setAAD(aad(factor.user_id, factor.id)); decipher.setAuthTag(Buffer.from(factor.secret_tag, 'base64'))
  return Buffer.concat([decipher.update(Buffer.from(factor.secret_ciphertext, 'base64')), decipher.final()]).toString('utf8')
}

export function generateTotpSecret() { return base32Encode(randomBytes(20)) }

export function totpCode(secret, options = {}) {
  const counter = options.counter ?? Math.floor((options.nowMs ?? Date.now()) / 30_000)
  const input = Buffer.alloc(8); input.writeBigUInt64BE(BigInt(counter))
  const digest = createHmac('sha1', base32Decode(secret)).update(input).digest()
  const offset = digest[digest.length - 1] & 15
  const number = (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000
  return String(number).padStart(6, '0')
}

export function matchingTotpCounter(secret, code, options = {}) {
  if (!/^\d{6}$/.test(String(code || ''))) return null
  const supplied = Buffer.from(String(code))
  const current = Math.floor((options.nowMs ?? Date.now()) / 30_000)
  for (const delta of [-1, 0, 1]) {
    if (timingSafeEqual(Buffer.from(totpCode(secret, { counter: current + delta })), supplied)) return current + delta
  }
  return null
}

export function otpauthUri(secret, username, config) {
  const label = encodeURIComponent(`${config.issuer}:${username}`)
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(config.issuer)}&algorithm=SHA1&digits=6&period=30`
}
