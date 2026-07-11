import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'

import { createDatabase } from '../db.js'
import { createApp } from '../index.js'
import { signToken } from '../auth.js'

async function withServer(run) {
  const database = createDatabase(':memory:', { seed: false })
  database.prepare("INSERT INTO users (username,password_hash,role,active,created_at) VALUES ('admin','x','admin',1,?)")
    .run(new Date().toISOString())
  database.prepare("INSERT INTO users (username,password_hash,role,active,created_at) VALUES ('editor','x','editor',1,?)")
    .run(new Date().toISOString())
  const server = createApp(database).listen(0)
  await once(server, 'listening')
  const baseUrl = `http://127.0.0.1:${server.address().port}`
  const token = signToken({ id: 1, username: 'admin', role: 'admin' })
  const editorToken = signToken({ id: 2, username: 'editor', role: 'editor' })
  const requestWithToken = (authToken, path, options = {}) => fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      authorization: `Bearer ${authToken}`,
      'content-type': 'application/json',
      origin: 'http://localhost:5173',
      'sec-fetch-site': 'same-origin',
      ...options.headers,
    },
  })
  const request = (path, options = {}) => requestWithToken(token, path, options)
  const requestAsEditor = (path, options = {}) => requestWithToken(editorToken, path, options)
  try {
    await run({ baseUrl, database, request, requestAsEditor })
  } finally {
    server.close()
    await once(server, 'close')
    database.close()
  }
}

test('public ledger hides private records and admin delete soft-voids', async () => {
  await withServer(async ({ database, request }) => {
    const common = { date: '2026-07-10', type: 'in', category: 'Donation', desc: 'Gift', by: 'Donor', amount: 100 }
    const publicCreate = await request('/api/transactions', { method: 'POST', body: JSON.stringify({ ...common, visibility: 'public' }) })
    const publicId = (await publicCreate.json()).transaction.id
    await request('/api/transactions', { method: 'POST', body: JSON.stringify({ ...common, visibility: 'private' }) })

    const before = await (await fetch(new URL('/api/transactions', publicCreate.url))).json()
    assert.deepEqual(before.transactions.map((transaction) => transaction.id), [publicId])

    const voidResponse = await request(`/api/transactions/${publicId}`, { method: 'DELETE', body: JSON.stringify({ reason: 'duplicate' }) })
    assert.equal(voidResponse.status, 200)
    assert.ok(database.prepare('SELECT voided_at FROM transactions WHERE id=?').get(publicId).voided_at)

    const after = await (await fetch(new URL('/api/transactions', publicCreate.url))).json()
    assert.equal(after.transactions.length, 0)
  })
})

test('records a partial family payment exactly once, preserves its plan, and voids atomically', async () => {
  await withServer(async ({ database, request }) => {
    const familyResponse = await request('/api/families', {
      method: 'POST',
      body: JSON.stringify({ name: 'Rahman Family', frequency: 'monthly', amount: 100, dueDay: 1, startDate: '2026-01-01' }),
    })
    assert.equal(familyResponse.status, 201)
    const family = (await familyResponse.json()).family
    const paymentBody = { requestId: 'test-payment-1', date: '2026-01-15', amount: 40, allocations: [{ periodKey: '2026-01', amount: 40 }] }
    const paymentResponse = await request(`/api/families/${family.id}/payments`, {
      method: 'POST',
      body: JSON.stringify(paymentBody),
    })
    assert.equal(paymentResponse.status, 201)
    const payment = (await paymentResponse.json()).payment
    const ledger = database.prepare('SELECT * FROM transactions WHERE payment_id=?').get(payment.id)
    assert.equal(ledger.visibility, 'private')
    assert.equal(ledger.amount, 40)

    const retryResponse = await request(`/api/families/${family.id}/payments`, {
      method: 'POST', body: JSON.stringify(paymentBody),
    })
    assert.equal(retryResponse.status, 200)
    assert.equal(database.prepare('SELECT COUNT(*) AS n FROM contribution_payments').get().n, 1)
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM transactions WHERE source_type IN ('contribution','family_contribution')").get().n, 1)

    const detail = await (await request(`/api/families/${family.id}?year=2026`)).json()
    assert.equal(detail.family.periods[0].paid, 40)
    assert.equal(detail.family.periods[0].outstanding, 60)

    const overview = await (await request('/api/admin/overview?year=2026&month=1')).json()
    assert.equal(overview.expected, 100)
    assert.equal(overview.collected, 40)
    assert.equal(overview.outstanding, 60)

    const planEdit = await request(`/api/families/${family.id}`, {
      method: 'PATCH', body: JSON.stringify({ amount: 150 }),
    })
    assert.equal(planEdit.status, 409)

    const voidResponse = await request(`/api/payments/${payment.id}`, {
      method: 'DELETE',
      body: JSON.stringify({ reason: 'entered twice' }),
    })
    assert.equal(voidResponse.status, 200)
    assert.ok(database.prepare('SELECT voided_at FROM contribution_payments WHERE id=?').get(payment.id).voided_at)
    assert.ok(database.prepare('SELECT voided_at FROM transactions WHERE payment_id=?').get(payment.id).voided_at)
  })
})

test('charges one family fee regardless of member count and separates its cash transaction from donations', async () => {
  await withServer(async ({ request }) => {
    const familyResponse = await request('/api/families', {
      method: 'POST',
      body: JSON.stringify({ name: 'Karim Family', frequency: 'monthly', amount: 40, dueDay: 10, startDate: '2026-07-01' }),
    })
    assert.equal(familyResponse.status, 201)
    const family = (await familyResponse.json()).family

    for (const name of ['Parent', 'Child One', 'Child Two']) {
      const memberResponse = await request(`/api/families/${family.id}/members`, {
        method: 'POST', body: JSON.stringify({ name }),
      })
      assert.equal(memberResponse.status, 201)
    }

    const beforePayment = await (await request('/api/admin/overview?year=2026&month=7')).json()
    assert.equal(beforePayment.activeFamilies, 1)
    assert.equal(beforePayment.expected, 40)
    assert.equal(beforePayment.outstanding, 40)

    const paymentResponse = await request(`/api/families/${family.id}/payments`, {
      method: 'POST',
      body: JSON.stringify({
        requestId: 'family-level-payment-1',
        date: '2026-07-15',
        amount: 40,
        allocations: [{ periodKey: '2026-07', amount: 40 }],
      }),
    })
    assert.equal(paymentResponse.status, 201)

    await request('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        date: '2026-07-16', type: 'in', category: 'সাধারণ অনুদান', desc: 'Donation', by: 'Donor', amount: 100,
      }),
    })

    const overview = await (await request('/api/admin/overview?year=2026&month=7')).json()
    assert.equal(overview.expected, 40)
    assert.equal(overview.collected, 40)
    assert.equal(overview.outstanding, 0)
    assert.equal(overview.monthIncome, 140)
    assert.equal(overview.monthFamilyContributions, 40)
    assert.equal(overview.monthOtherIncome, 100)

    const ledger = await (await request('/api/admin/transactions')).json()
    const familyTransactions = ledger.transactions.filter((transaction) => transaction.sourceType === 'family_contribution')
    assert.equal(familyTransactions.length, 1)
    assert.equal(familyTransactions[0].familyId, family.id)
    assert.equal(familyTransactions[0].category, 'পারিবারিক চাঁদা')
    assert.equal(familyTransactions[0].amount, 40)
  })
})

test('enforces current account state and role on accounting endpoints', async () => {
  await withServer(async ({ baseUrl, database, request, requestAsEditor }) => {
    assert.equal((await fetch(`${baseUrl}/api/families`)).status, 401)
    assert.equal((await requestAsEditor('/api/families')).status, 200)
    assert.equal((await requestAsEditor('/api/families', {
      method: 'POST',
      body: JSON.stringify({ name: 'Blocked', frequency: 'monthly', amount: 100, dueDay: 1, startDate: '2026-01-01' }),
    })).status, 403)

    database.prepare('UPDATE users SET active=0 WHERE id=2').run()
    assert.equal((await requestAsEditor('/api/families')).status, 401)

    database.prepare("UPDATE users SET role='editor' WHERE id=1").run()
    assert.equal((await request('/api/audit-logs')).status, 403)
  })
})
