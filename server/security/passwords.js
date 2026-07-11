import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import argon2 from 'argon2'
import bcrypt from 'bcryptjs'

export const PASSWORD_POLICY_VERSION = 1
export const MIN_PASSWORD_LENGTH = 12
export const MAX_PASSWORD_LENGTH = 256

const ARGON2_OPTIONS = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  hashLength: 32,
})
const commonPasswords = new Set(
  readFileSync(fileURLToPath(new URL('./common-passwords.v1.txt', import.meta.url)), 'utf8')
    .split(/\r?\n/)
    .map((value) => value.trim().normalize('NFKC').toLocaleLowerCase('en-US'))
    .filter(Boolean),
)
const DUMMY_PASSWORD = 'dummy credential timing equalizer'
const DUMMY_BCRYPT_HASH = bcrypt.hashSync(DUMMY_PASSWORD, 10)
const DUMMY_ARGON_HASH = argon2.hash(DUMMY_PASSWORD, {
  ...ARGON2_OPTIONS,
  salt: Buffer.from('masjid-login-v1!'),
})

function passwordLength(password) {
  return [...password].length
}

export function validatePassword(password) {
  if (typeof password !== 'string') return { ok: false, code: 'required' }
  const length = passwordLength(password)
  if (length < MIN_PASSWORD_LENGTH) return { ok: false, code: 'too_short' }
  if (length > MAX_PASSWORD_LENGTH) return { ok: false, code: 'too_long' }
  const comparison = password.normalize('NFKC').trim().toLocaleLowerCase('en-US')
  if (commonPasswords.has(comparison)) return { ok: false, code: 'common' }
  return { ok: true, code: null }
}

export function argon2WritesEnabled(env = process.env) {
  return env.PASSWORD_ARGON2_WRITES === 'true'
}

export function isArgon2Hash(hash) {
  return typeof hash === 'string' && hash.startsWith('$argon2id$')
}

function isBcryptHash(hash) {
  return typeof hash === 'string' && /^\$2[aby]\$/.test(hash)
}

export function needsPasswordRehash(hash) {
  return !isArgon2Hash(hash)
}

export async function hashPassword(password, options = {}) {
  if (options.argon2Writes === true) return argon2.hash(password, ARGON2_OPTIONS)
  // Compatibility release: keep standard bcrypt writes until the retained
  // rollback build is deployed and PASSWORD_ARGON2_WRITES is explicitly set.
  return bcrypt.hashSync(password, 10)
}

export async function verifyPassword(password, hash) {
  if (typeof password !== 'string' || typeof hash !== 'string') return false
  try {
    if (isArgon2Hash(hash)) return await argon2.verify(hash, password)
    if (isBcryptHash(hash)) return bcrypt.compareSync(password, hash)
    return false
  } catch {
    return false
  }
}

/**
 * Run one Argon2id and one bcrypt verification for every credential attempt so
 * missing accounts and mixed legacy hash types have a comparable work shape.
 */
export async function verifyLoginPassword(password, hash) {
  const dummyArgonHash = await DUMMY_ARGON_HASH
  if (isArgon2Hash(hash)) {
    const [verified] = await Promise.all([
      verifyPassword(password, hash),
      verifyPassword(password, DUMMY_BCRYPT_HASH),
    ])
    return verified
  }
  if (isBcryptHash(hash)) {
    const [verified] = await Promise.all([
      verifyPassword(password, hash),
      verifyPassword(password, dummyArgonHash),
    ])
    return verified
  }
  await Promise.all([
    verifyPassword(password, DUMMY_BCRYPT_HASH),
    verifyPassword(password, dummyArgonHash),
  ])
  return false
}
