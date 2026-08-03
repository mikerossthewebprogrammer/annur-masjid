#!/usr/bin/env node
// Imports families from a CSV into a running annur-masjid API via /api/families/import.
//
//   node scripts/import-families.mjs data/families-2026-2027.csv
//
// Env:
//   API_BASE        default http://localhost:3001
//   APP_ORIGIN      default http://localhost:5173 (must be an allowed origin on the server)
//   ADMIN_USERNAME  default admin
//   ADMIN_PASSWORD  default admin123
//
// CSV columns (header row required, case-insensitive):
//   code,name,headname,phone,address,frequency,amount,dueday,startdate,active,notes

import { readFileSync } from 'node:fs'

const args = process.argv.slice(2)
const checkOnly = args.includes('--check')
const csvPath = args.find((arg) => !arg.startsWith('--'))
if (!csvPath && !checkOnly) {
  console.error('Usage: node scripts/import-families.mjs [--check] <families.csv>')
  process.exit(1)
}

const base = (process.env.API_BASE || 'http://localhost:3001').replace(/\/$/, '')
const origin = (process.env.APP_ORIGIN || 'http://localhost:5173').replace(/\/$/, '')
const username = process.env.ADMIN_USERNAME || 'admin'
const password = process.env.ADMIN_PASSWORD || 'admin123'

// The API rejects writes without an allowed Origin, Fetch Metadata headers,
// and — for cookie sessions — the client auth version plus a CSRF proof.
const baseHeaders = {
  'content-type': 'application/json',
  origin,
  'sec-fetch-site': 'same-origin',
  'sec-fetch-mode': 'cors',
  'sec-fetch-dest': 'empty',
  'x-client-auth-version': '2',
}

function parseCsv(text) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i += 1 }
      else if (char === '"') quoted = false
      else field += char
      continue
    }
    if (char === '"') quoted = true
    else if (char === ',') { row.push(field); field = '' }
    else if (char === '\n') { row.push(field); rows.push(row); row = []; field = '' }
    else if (char !== '\r') field += char
  }
  if (field || row.length) { row.push(field); rows.push(row) }
  return rows.filter((entry) => entry.some((value) => value.trim() !== ''))
}

function toDrafts(text) {
  const rows = parseCsv(text)
  if (rows.length < 2) throw new Error('CSV has no data rows')
  const headers = rows[0].map((value) => value.trim().toLowerCase())
  for (const required of ['code', 'name', 'amount', 'startdate']) {
    if (!headers.includes(required)) throw new Error(`CSV is missing the "${required}" column`)
  }
  const at = (row, key) => row[headers.indexOf(key)]?.trim() || ''
  return rows.slice(1).map((row) => ({
    code: at(row, 'code'),
    name: at(row, 'name'),
    headName: at(row, 'headname'),
    phone: at(row, 'phone'),
    address: at(row, 'address'),
    frequency: at(row, 'frequency').toLowerCase() === 'annual' ? 'annual' : 'monthly',
    amount: Number(at(row, 'amount')),
    dueDay: Number(at(row, 'dueday')) || 1,
    startDate: at(row, 'startdate'),
    active: !['false', '0', 'no', 'inactive'].includes(at(row, 'active').toLowerCase()),
    notes: at(row, 'notes'),
  }))
}

async function main() {
  // Parse whenever a CSV is given, even under --check, so the clash report has
  // something to compare the target roster against.
  const drafts = csvPath ? toDrafts(readFileSync(csvPath, 'utf8')) : []
  if (csvPath) console.log(`Parsed ${drafts.length} families from ${csvPath}`)

  const loginRes = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: baseHeaders,
    body: JSON.stringify({ username, password }),
  })
  const login = await loginRes.json()
  if (!loginRes.ok) throw new Error(`Login failed (${loginRes.status}): ${login.error || ''}`)
  if (login.authState !== 'authenticated') {
    throw new Error(`Login needs MFA (authState=${login.authState}); import through the dashboard CSV button instead`)
  }
  const cookie = (loginRes.headers.getSetCookie?.() || []).map((value) => value.split(';')[0]).join('; ')
  const authHeaders = { ...baseHeaders, cookie, 'X-CSRF-Token': login.csrfToken }

  // Always report what is already there. Importing onto an existing roster is
  // the mistake worth catching before it happens, not after.
  const year = new Date().getFullYear()
  const existingRes = await fetch(`${base}/api/families?year=${year}&status=all`, { headers: authHeaders })
  if (existingRes.ok) {
    const existing = (await existingRes.json()).families || []
    console.log(`Target already holds ${existing.length} families`)
    if (existing.length) {
      const codes = existing.map((family) => family.code).sort()
      console.log(`  codes ${codes[0]} … ${codes[codes.length - 1]}`)
      const clashes = drafts.filter((draft) => codes.includes(draft.code)).map((draft) => draft.code)
      if (clashes.length) {
        console.log(`  ${clashes.length} of the CSV codes already exist and would be rejected: ${clashes.slice(0, 5).join(', ')}${clashes.length > 5 ? ' …' : ''}`)
      }
    }
  } else {
    console.log(`Could not read the existing roster (${existingRes.status})`)
  }

  if (checkOnly) {
    console.log('Check only — nothing was written.')
    return
  }

  const importRes = await fetch(`${base}/api/families/import`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ rows: drafts }),
  })
  const result = await importRes.json()
  if (!importRes.ok) throw new Error(`Import failed (${importRes.status}): ${result.error || ''}`)

  console.log(`Imported ${result.imported} families`)
  if (result.errors?.length) {
    console.log(`${result.errors.length} row(s) failed:`)
    result.errors.forEach((entry) => console.log(`  row ${entry.row}: ${entry.error}`))
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
