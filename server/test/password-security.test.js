import test from 'node:test'
import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'

import {
  hashPassword,
  needsPasswordRehash,
  validatePassword,
  verifyPassword,
} from '../security/passwords.js'

test('password policy rejects short and common passwords without composition rules', () => {
  assert.equal(validatePassword('short').ok, false)
  assert.equal(validatePassword('password1234').ok, false)
  assert.equal(validatePassword('correct horse battery staple').ok, false)
  assert.equal(validatePassword('একটি দীর্ঘ নিরাপদ বাক্য ২০২৬').ok, true)
  assert.equal(validatePassword(`${'界'.repeat(64)} with spaces`).ok, true)
})

test('verifies legacy bcrypt and Argon2id while feature-gating new Argon2 writes', async () => {
  const password = 'Long unique passphrase 2026!'
  const legacyHash = bcrypt.hashSync(password, 10)
  assert.equal(await verifyPassword(password, legacyHash), true)
  assert.equal(needsPasswordRehash(legacyHash), true)

  const compatibilityHash = await hashPassword(password, { argon2Writes: false })
  assert.match(compatibilityHash, /^\$2[aby]\$/)
  assert.equal(await verifyPassword(password, compatibilityHash), true)
  assert.equal(await verifyPassword(`${password}x`, compatibilityHash), false)
  assert.equal(needsPasswordRehash(compatibilityHash), true)

  const argonHash = await hashPassword(password, { argon2Writes: true })
  assert.match(argonHash, /^\$argon2id\$/)
  assert.equal(await verifyPassword(password, argonHash), true)
  assert.equal(await verifyPassword(`${password}x`, argonHash), false)
  assert.equal(needsPasswordRehash(argonHash), false)
})
