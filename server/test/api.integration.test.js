import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createDatabase } from '../db.js'
import { createApp } from '../index.js'
import { signToken } from '../auth.js'

async function withServer(run) {
  const billingDocumentsDir = mkdtempSync(join(tmpdir(), 'masjid-billing-documents-'))
  const database = createDatabase(':memory:', { seed: false })
  database.prepare("INSERT INTO users (username,password_hash,role,active,created_at) VALUES ('admin','x','admin',1,?)")
    .run(new Date().toISOString())
  database.prepare("INSERT INTO users (username,password_hash,role,active,created_at) VALUES ('editor','x','editor',1,?)")
    .run(new Date().toISOString())
  const server = createApp(database, { billingDocumentsDir }).listen(0)
  await once(server, 'listening')
  const baseUrl = `http://127.0.0.1:${server.address().port}`
  const token = signToken({ id: 1, username: 'admin', role: 'admin' })
  const editorToken = signToken({ id: 2, username: 'editor', role: 'editor' })
  const requestWithToken = (authToken, path, options = {}) => {
    const headers = {
      authorization: `Bearer ${authToken}`,
      'content-type': 'application/json',
      origin: 'http://localhost:5173',
      'sec-fetch-site': 'same-origin',
      ...options.headers,
    }
    if (options.body instanceof FormData) delete headers['content-type']
    return fetch(`${baseUrl}${path}`, { ...options, headers })
  }
  const multipartOptions = (body) => ({ method: 'POST', body })
  const request = (path, options = {}) => requestWithToken(token, path, options)
  const requestAsEditor = (path, options = {}) => requestWithToken(editorToken, path, options)
  try {
    await run({ baseUrl, billingDocumentsDir, database, multipartOptions, request, requestAsEditor })
  } finally {
    server.close()
    await once(server, 'close')
    database.close()
    rmSync(billingDocumentsDir, { recursive: true, force: true })
  }
}

test('stores, lists, downloads, audits, and deletes administrator billing documents', async () => {
  await withServer(async ({ billingDocumentsDir, database, multipartOptions, request, requestAsEditor }) => {
    const pdf = Buffer.from('%PDF-1.7\nreceipt fixture')
    const uploadBody = new FormData()
    uploadBody.append('file', new Blob([pdf], { type: 'application/pdf' }), 'July electricity.pdf')
    uploadBody.append('documentDate', '2026-07-12')
    uploadBody.append('note', 'Paid by bank')
    const upload = await request('/api/admin/billing-documents', multipartOptions(uploadBody))
    assert.equal(upload.status, 201)
    const uploaded = (await upload.json()).document
    assert.equal(uploaded.name, 'July electricity.pdf')
    assert.equal(uploaded.documentDate, '2026-07-12')
    assert.equal(uploaded.note, 'Paid by bank')
    assert.equal(uploaded.mimeType, 'application/pdf')
    assert.equal(uploaded.sizeBytes, pdf.length)
    assert.equal(uploaded.uploadedBy, 'admin')

    assert.equal((await requestAsEditor('/api/admin/billing-documents')).status, 403)
    const list = await request('/api/admin/billing-documents')
    assert.equal(list.status, 200)
    assert.deepEqual((await list.json()).documents, [uploaded])

    const updatedResponse = await request(`/api/admin/billing-documents/${uploaded.id}`, {
      method: 'PATCH', body: JSON.stringify({ documentDate: '2026-07-13', note: 'Paid and verified' }),
    })
    assert.equal(updatedResponse.status, 200)
    const updated = (await updatedResponse.json()).document
    assert.equal(updated.documentDate, '2026-07-13')
    assert.equal(updated.note, 'Paid and verified')

    const stored = database.prepare('SELECT stored_name FROM billing_documents WHERE id=?').get(uploaded.id)
    assert.deepEqual(readFileSync(join(billingDocumentsDir, stored.stored_name)), pdf)

    const storedPath = join(billingDocumentsDir, stored.stored_name)
    const hiddenPath = `${storedPath}.hidden`
    renameSync(storedPath, hiddenPath)
    const missingDownload = await request(`/api/admin/billing-documents/${uploaded.id}/file`)
    assert.equal(missingDownload.status, 404)
    assert.match(missingDownload.headers.get('content-type'), /^application\/json/)
    assert.equal(missingDownload.headers.get('content-disposition'), null)
    renameSync(hiddenPath, storedPath)

    const download = await request(`/api/admin/billing-documents/${uploaded.id}/file`)
    assert.equal(download.status, 200)
    assert.equal(download.headers.get('content-type'), 'application/pdf')
    assert.match(download.headers.get('content-disposition'), /^attachment; filename="July electricity\.pdf"; filename\*=UTF-8''/)
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), pdf)

    const remove = await request(`/api/admin/billing-documents/${uploaded.id}`, { method: 'DELETE' })
    assert.equal(remove.status, 200)
    assert.equal((await request(`/api/admin/billing-documents/${uploaded.id}`, { method: 'DELETE' })).status, 404)
    assert.equal(database.prepare('SELECT COUNT(*) AS n FROM billing_documents').get().n, 0)
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE entity_type='billing_document'").get().n, 3)
  })
})

test('rejects production billing storage outside the configured persistent volume', () => {
  const database = createDatabase(':memory:', { seed: false })
  try {
    assert.throws(() => createApp(database, {
      env: {
        NODE_ENV: 'production',
        DB_PATH: '/data/data.sqlite',
        RAILWAY_VOLUME_MOUNT_PATH: '/data',
        BILLING_DOCUMENTS_DIR: '/tmp/ephemeral-documents',
      },
    }), /must be inside RAILWAY_VOLUME_MOUNT_PATH/)
  } finally {
    database.close()
  }
})

test('rejects invalid or disguised billing document uploads without persisting a record', async () => {
  await withServer(async ({ database, multipartOptions, request, requestAsEditor }) => {
    const form = (contents, date) => {
      const body = new FormData()
      body.append('file', new Blob([contents], { type: 'application/pdf' }), 'receipt.pdf')
      body.append('documentDate', date)
      return body
    }
    const invalidDate = await request('/api/admin/billing-documents', multipartOptions(form('%PDF-1.7\nfixture', 'not-a-date')))
    assert.equal(invalidDate.status, 400)

    const disguised = await request('/api/admin/billing-documents', multipartOptions(form('<script>alert(1)</script>', '2026-07-12')))
    assert.equal(disguised.status, 400)

    const editorUpload = await requestAsEditor('/api/admin/billing-documents', multipartOptions(form('%PDF-1.7\nfixture', '2026-07-12')))
    assert.equal(editorUpload.status, 403)
    assert.equal(database.prepare('SELECT COUNT(*) AS n FROM billing_documents').get().n, 0)
  })
})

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
    // Public since the roster publishes each household's paid total anyway, and
    // the Accounts totals have always counted this row. Marking it private made
    // the public ledger list disagree with the balance shown above it.
    assert.equal(ledger.visibility, 'public')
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

// Builds a roster spanning every reachable contribution status, both tiers,
// and three houses. Annual periods are used because a single period maps
// cleanly onto one status.
async function seedFilterRoster(request) {
  const make = async (body) => {
    const response = await request('/api/families', { method: 'POST', body: JSON.stringify(body) })
    assert.equal(response.status, 201)
    return (await response.json()).family
  }
  const pay = async (family, amount, periodKey) => {
    const response = await request(`/api/families/${family.id}/payments`, {
      method: 'POST',
      body: JSON.stringify({
        requestId: `seed-roster-payment-${family.id}`,
        date: '2026-02-01',
        amount,
        allocations: [{ periodKey, amount }],
      }),
    })
    assert.equal(response.status, 201)
  }

  // Due 2026-01-01 (past) and settled in full.
  const paid = await make({
    name: 'Paid Household', frequency: 'annual', amount: 1200, dueDay: 1,
    startDate: '2026-01-01', address: 'সরকারবাড়ী',
  })
  await pay(paid, 1200, '2026')

  // Due 2026-12-28 (future) with part of the fee received.
  const partial = await make({
    name: 'Partial Household', frequency: 'annual', amount: 1200, dueDay: 28,
    startDate: '2026-12-01', address: 'ফকিরবাড়ী',
  })
  await pay(partial, 500, '2026')

  // Due 2026-01-01 (past) with nothing received.
  const overdue = await make({
    name: 'Overdue Household', frequency: 'annual', amount: 700, dueDay: 1,
    startDate: '2026-01-01', address: 'সরকারবাড়ী',
  })

  // Due 2026-12-28 (future) with nothing received.
  const notDue = await make({
    name: 'Not Yet Due Household', frequency: 'annual', amount: 700, dueDay: 28,
    startDate: '2026-12-01', address: 'গোয়ালবাড়ী',
  })

  // Starts in a later year, so 2026 generates no periods at all.
  const noPeriods = await make({
    name: 'Future Roster Household', frequency: 'annual', amount: 700, dueDay: 1,
    startDate: '2027-05-01', address: 'গোয়ালবাড়ী',
  })

  return { paid, partial, overdue, notDue, noPeriods }
}

const namesOf = (payload) => payload.families.map((family) => family.name).sort()

test('filters families by contribution status, tier, and house without collapsing the option lists', async () => {
  await withServer(async ({ request }) => {
    const roster = await seedFilterRoster(request)

    const statusFor = async (status) =>
      namesOf(await (await request(`/api/families?year=2026&status=${status}`)).json())

    assert.deepEqual(await statusFor('paid'), ['Paid Household'])
    assert.deepEqual(await statusFor('partial'), ['Partial Household'])
    assert.deepEqual(await statusFor('overdue'), ['Overdue Household'])
    assert.deepEqual(await statusFor('not_due'), ['Not Yet Due Household'])
    // A family whose plan starts in a later year has no 2026 period to be
    // measured against, which summarizePeriods reports as unpaid.
    assert.deepEqual(await statusFor('unpaid'), ['Future Roster Household'])

    // Deactivating the fully-paid household must not change its payment status,
    // proving the record axis and the contribution axis stay independent.
    const deactivate = await request(`/api/families/${roster.paid.id}`, {
      method: 'PATCH', body: JSON.stringify({ active: false }),
    })
    assert.equal(deactivate.status, 200)
    assert.deepEqual(await statusFor('inactive'), ['Paid Household'])
    assert.deepEqual(await statusFor('paid'), ['Paid Household'])

    const tier1200 = await (await request('/api/families?year=2026&amount=1200')).json()
    assert.deepEqual(namesOf(tier1200), ['Paid Household', 'Partial Household'])

    const goyal = await (await request('/api/families?year=2026&house=গোয়ালবাড়ী')).json()
    assert.deepEqual(namesOf(goyal), ['Future Roster Household', 'Not Yet Due Household'])

    // Both filters apply together, not either.
    const combined = await (await request('/api/families?year=2026&amount=700&status=overdue')).json()
    assert.deepEqual(namesOf(combined), ['Overdue Household'])

    // Options come from the unfiltered roster: filtering to one tier must still
    // offer the other, or the dropdown strands the user on its current value.
    assert.deepEqual(tier1200.options.amounts, [1200, 700])
    assert.deepEqual(goyal.options.amounts, [1200, 700])
    assert.deepEqual(
      [...goyal.options.houses].sort(),
      ['গোয়ালবাড়ী', 'ফকিরবাড়ী', 'সরকারবাড়ী'].sort(),
    )

    // An unrecognized status falls back to the full roster rather than erroring.
    const bogus = await request('/api/families?year=2026&status=not-a-status')
    assert.equal(bogus.status, 200)
    assert.equal((await bogus.json()).families.length, 5)

    // The list still carries house so the UI can display it.
    const all = await (await request('/api/families?year=2026')).json()
    assert.equal(all.families.find((family) => family.name === 'Overdue Household').address, 'সরকারবাড়ী')

    // Search continues to match code, name, and phone.
    const searched = await (await request('/api/families?year=2026&search=overdue')).json()
    assert.deepEqual(namesOf(searched), ['Overdue Household'])
  })
})

test('serves contribution metrics for the active roster from a route the :id handler cannot shadow', async () => {
  await withServer(async ({ baseUrl, request }) => {
    const roster = await seedFilterRoster(request)

    const response = await request('/api/families/metrics?year=2026')
    // A 404 here means Express matched "metrics" as :id instead.
    assert.equal(response.status, 200)
    const { metrics } = await response.json()

    // 1200 + 1200 + 700 + 700, plus 0 for the household with no 2026 period.
    assert.equal(metrics.progress.expected, 3800)
    assert.equal(metrics.progress.collected, 1700)
    assert.equal(metrics.progress.outstanding, 2100)
    assert.equal(metrics.progress.households, 5)
    assert.deepEqual(metrics.statuses, { paid: 1, partial: 1, unpaid: 1, overdue: 1, not_due: 1 })

    assert.deepEqual(metrics.tiers.map((tier) => [tier.key, tier.households]), [[1200, 2], [700, 3]])
    assert.equal(metrics.tiers.reduce((sum, tier) => sum + tier.expected, 0), metrics.progress.expected)
    assert.deepEqual(
      metrics.houses.map((house) => [house.key, house.households]).sort(),
      [['গোয়ালবাড়ী', 2], ['ফকিরবাড়ী', 1], ['সরকারবাড়ী', 2]].sort(),
    )

    // Both seeded payments landed in February.
    assert.equal(metrics.monthly.length, 12)
    assert.equal(metrics.monthly[1].amount, 1700)
    assert.equal(metrics.monthly[11].cumulative, 1700)

    // Deactivating a household removes it from every metric.
    await request(`/api/families/${roster.overdue.id}`, {
      method: 'PATCH', body: JSON.stringify({ active: false }),
    })
    const after = (await (await request('/api/families/metrics?year=2026')).json()).metrics
    assert.equal(after.progress.households, 4)
    assert.equal(after.progress.expected, 3100)
    assert.equal(after.statuses.overdue, 0)

    assert.equal((await request('/api/families/metrics?year=1500')).status, 400)
    assert.equal((await fetch(`${baseUrl}/api/families/metrics?year=2026`)).status, 401)
  })
})

test('contribution metrics stay at zero before any payment is recorded', async () => {
  await withServer(async ({ request }) => {
    const created = await request('/api/families', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Unpaid Household', frequency: 'annual', amount: 1200,
        dueDay: 1, startDate: '2026-01-01', address: 'সরকারবাড়ী',
      }),
    })
    assert.equal(created.status, 201)

    const { metrics } = await (await request('/api/families/metrics?year=2026')).json()
    assert.equal(metrics.progress.collected, 0)
    assert.equal(metrics.progress.collectionRate, 0, 'must be 0, not NaN')
    assert.ok(metrics.monthly.every((point) => point.cumulative === 0))
  })
})

// Fields that must never reach the public surface. Checked recursively so a
// nested payment or metric object cannot smuggle one through.
const FORBIDDEN_PUBLIC_FIELDS = [
  'notes', 'note', 'received_by', 'receivedBy', 'voided_at', 'voidedAt',
  'void_reason', 'voidReason', 'voided_by', 'voidedBy',
  'request_key', 'requestKey', 'ledger_transaction_id', 'ledgerTransactionId',
  'created_by', 'createdBy', 'password_hash',
]

function assertNoForbiddenFields(value, path = 'response') {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoForbiddenFields(item, `${path}[${index}]`))
    return
  }
  if (!value || typeof value !== 'object') return
  for (const key of Object.keys(value)) {
    assert.ok(
      !FORBIDDEN_PUBLIC_FIELDS.includes(key),
      `${path}.${key} must not be published`,
    )
    assertNoForbiddenFields(value[key], `${path}.${key}`)
  }
}

test('public family endpoints publish an allowlist and never leak internal fields', async () => {
  await withServer(async ({ baseUrl, database, request }) => {
    const roster = await seedFilterRoster(request)
    // Internal-only text that must not appear anywhere in a public payload.
    await request(`/api/families/${roster.paid.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ notes: 'INTERNAL-COMMITTEE-NOTE', phone: '01711111111' }),
    })

    const publicGet = (path) => fetch(`${baseUrl}${path}`)

    const listResponse = await publicGet('/api/public/families?year=2026')
    assert.equal(listResponse.status, 200, 'public list must not require auth')
    const list = await listResponse.json()
    assertNoForbiddenFields(list)
    assert.ok(!JSON.stringify(list).includes('INTERNAL-COMMITTEE-NOTE'))

    // Phone is published deliberately: the roster doubles as a contact list.
    const paidRow = list.families.find((family) => family.name === 'Paid Household')
    assert.equal(paidRow.phone, '01711111111')
    assert.equal(paidRow.address, 'সরকারবাড়ী')
    assert.equal(paidRow.status, 'paid')
    assert.equal(paidRow.amount, 1200)

    // Inactive households drop off the public roster but stay in the admin list.
    await request(`/api/families/${roster.overdue.id}`, {
      method: 'PATCH', body: JSON.stringify({ active: false }),
    })
    const afterDeactivate = await (await publicGet('/api/public/families?year=2026')).json()
    assert.ok(!afterDeactivate.families.some((family) => family.name === 'Overdue Household'))
    const adminList = await (await request('/api/families?year=2026&status=inactive')).json()
    assert.ok(adminList.families.some((family) => family.name === 'Overdue Household'))

    // Detail exposes payments, but only date/amount/method/reference.
    const detailResponse = await publicGet(`/api/public/families/${roster.paid.id}?year=2026`)
    assert.equal(detailResponse.status, 200)
    const detail = await detailResponse.json()
    assertNoForbiddenFields(detail)
    assert.equal(detail.family.payments.length, 1)
    assert.deepEqual(
      Object.keys(detail.family.payments[0]).sort(),
      ['amount', 'date', 'method', 'reference'],
    )

    // An inactive household is not readable by direct id either.
    assert.equal((await publicGet(`/api/public/families/${roster.overdue.id}?year=2026`)).status, 404)
    assert.equal((await publicGet('/api/public/families/999999?year=2026')).status, 404)

    const metricsResponse = await publicGet('/api/public/contribution-metrics?year=2026')
    assert.equal(metricsResponse.status, 200)
    const publicMetrics = (await metricsResponse.json()).metrics
    assertNoForbiddenFields(publicMetrics)

    // Public and admin metrics agree even with an inactive family present.
    const adminMetrics = (await (await request('/api/families/metrics?year=2026')).json()).metrics
    assert.equal(publicMetrics.progress.expected, adminMetrics.progress.expected)
    assert.equal(publicMetrics.progress.collected, adminMetrics.progress.collected)
    assert.equal(publicMetrics.progress.outstanding, adminMetrics.progress.outstanding)

    // Filters partition the public list the same way they do the admin list.
    const publicTier = await (await publicGet('/api/public/families?year=2026&amount=700')).json()
    assert.deepEqual(namesOf(publicTier), ['Future Roster Household', 'Not Yet Due Household'])
    assert.deepEqual(publicTier.options.amounts, [1200, 700])

    assert.equal((await publicGet('/api/public/families?year=1500')).status, 400)
    assert.equal((await publicGet('/api/public/contribution-metrics?year=1500')).status, 400)

    // The public surface is read-only.
    const write = await fetch(`${baseUrl}/api/public/families`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:5173', 'sec-fetch-site': 'same-origin' },
      body: JSON.stringify({ name: 'Injected' }),
    })
    assert.ok(write.status === 404 || write.status === 405, `expected no public write route, got ${write.status}`)
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM families WHERE name='Injected'").get().n, 0)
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

test('the public ledger adds up to the published finance total, family চাঁদা included', async () => {
  await withServer(async ({ baseUrl, request }) => {
    const family = (await (await request('/api/families', {
      method: 'POST',
      body: JSON.stringify({ name: 'Reconcile Family', frequency: 'monthly', amount: 40, dueDay: 10, startDate: '2026-07-01' }),
    })).json()).family

    await request(`/api/families/${family.id}/payments`, {
      method: 'POST',
      body: JSON.stringify({
        requestId: 'reconcile-payment-1',
        date: '2026-07-15',
        amount: 40,
        allocations: [{ periodKey: '2026-07', amount: 40 }],
      }),
    })
    await request('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        date: '2026-07-16', type: 'in', category: 'সাধারণ অনুদান', desc: 'Donation', by: 'Donor', amount: 100,
      }),
    })

    // Both surfaces are unauthenticated — exactly what a visitor sees.
    const { transactions } = await (await fetch(`${baseUrl}/api/transactions`)).json()
    const summary = await (await fetch(`${baseUrl}/api/finance-summary`)).json()

    const listedIncome = transactions.filter((t) => t.type === 'in').reduce((sum, t) => sum + t.amount, 0)
    assert.equal(listedIncome, 140, 'public list must include the 40 চাঁদা alongside the 100 donation')
    assert.equal(summary.totalIncome, listedIncome, 'hero total must equal the sum of the listed rows')

    // sourceType must reach the public payload or the screen's চাঁদা filter chip
    // silently matches nothing.
    const chanda = transactions.filter((t) => t.sourceType === 'family_contribution')
    assert.equal(chanda.length, 1)
    assert.equal(chanda[0].amount, 40)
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
