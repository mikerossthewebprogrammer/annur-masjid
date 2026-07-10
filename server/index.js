import express from 'express'
import cors from 'cors'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { db } from './db.js'
import {
  hashPassword,
  verifyPassword,
  signToken,
  requireAuth,
  requireAdmin,
} from './auth.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DIST_DIR = join(__dirname, '..', 'dist')

const app = express()
app.use(cors())
app.use(express.json())

const now = () => new Date().toISOString()
const publicUser = (u) => ({ id: u.id, username: u.username, role: u.role, active: !!u.active, created_at: u.created_at })

// ---------- Auth ----------
app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body || {}
  if (!username || !password) return res.status(400).json({ error: 'ইউজারনেম ও পাসওয়ার্ড দিন' })
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username)
  if (!user || !user.active || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'ভুল ইউজারনেম বা পাসওয়ার্ড' })
  }
  res.json({ token: signToken(user), user: publicUser(user) })
})

app.get('/api/auth/me', requireAuth, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.sub)
  if (!user || !user.active) return res.status(401).json({ error: 'অ্যাকাউন্ট নিষ্ক্রিয়' })
  res.json({ user: publicUser(user) })
})

// Change own password
app.post('/api/auth/password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body || {}
  if (!newPassword || newPassword.length < 6) return res.status(400).json({ error: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষর' })
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.sub)
  if (!user || !verifyPassword(currentPassword || '', user.password_hash)) {
    return res.status(400).json({ error: 'বর্তমান পাসওয়ার্ড ভুল' })
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), user.id)
  res.json({ ok: true })
})

// ---------- Users (admin only) ----------
app.get('/api/users', requireAuth, requireAdmin, (_req, res) => {
  const users = db.prepare('SELECT * FROM users ORDER BY created_at').all()
  res.json({ users: users.map(publicUser) })
})

app.post('/api/users', requireAuth, requireAdmin, (req, res) => {
  const { username, password, role } = req.body || {}
  if (!username || !password) return res.status(400).json({ error: 'ইউজারনেম ও পাসওয়ার্ড দিন' })
  if (password.length < 6) return res.status(400).json({ error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষর' })
  const wantRole = role === 'admin' ? 'admin' : 'editor'
  const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username)
  if (exists) return res.status(409).json({ error: 'এই ইউজারনেম আগে থেকেই আছে' })
  const info = db
    .prepare('INSERT INTO users (username, password_hash, role, active, created_at) VALUES (?,?,?,1,?)')
    .run(username, hashPassword(password), wantRole, now())
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid)
  res.status(201).json({ user: publicUser(user) })
})

app.patch('/api/users/:id', requireAuth, requireAdmin, (req, res) => {
  const id = Number(req.params.id)
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id)
  if (!user) return res.status(404).json({ error: 'ব্যবহারকারী পাওয়া যায়নি' })
  const { role, active, password } = req.body || {}

  // Guard: never strip the last active admin (avoid lockout).
  if ((role === 'editor' || active === false) && user.role === 'admin') {
    const admins = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin' AND active=1").get().n
    if (admins <= 1) return res.status(400).json({ error: 'শেষ সক্রিয় অ্যাডমিনকে পরিবর্তন করা যাবে না' })
  }

  if (role === 'admin' || role === 'editor') db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id)
  if (typeof active === 'boolean') db.prepare('UPDATE users SET active = ? WHERE id = ?').run(active ? 1 : 0, id)
  if (password) {
    if (password.length < 6) return res.status(400).json({ error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষর' })
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), id)
  }
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(id)
  res.json({ user: publicUser(updated) })
})

// ---------- Transactions ----------
// Public read (the site's Accounts page shows these to everyone).
app.get('/api/transactions', (_req, res) => {
  const rows = db.prepare('SELECT * FROM transactions ORDER BY date DESC, id DESC').all()
  res.json({ transactions: rows.map(toApiTxn) })
})

// Any logged-in user (admin or editor) may write.
app.post('/api/transactions', requireAuth, (req, res) => {
  const err = validateTxn(req.body)
  if (err) return res.status(400).json({ error: err })
  const { date, type, category, desc, by, amount } = req.body
  const id = 't' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36)
  db.prepare(
    'INSERT INTO transactions (id,date,type,category,description,party,amount,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
  ).run(id, date, type, category, desc, by, Math.round(amount), req.user.sub, now())
  res.status(201).json({ transaction: toApiTxn(db.prepare('SELECT * FROM transactions WHERE id = ?').get(id)) })
})

app.patch('/api/transactions/:id', requireAuth, (req, res) => {
  const row = db.prepare('SELECT * FROM transactions WHERE id = ?').get(req.params.id)
  if (!row) return res.status(404).json({ error: 'লেনদেন পাওয়া যায়নি' })
  const err = validateTxn(req.body)
  if (err) return res.status(400).json({ error: err })
  const { date, type, category, desc, by, amount } = req.body
  db.prepare(
    'UPDATE transactions SET date=?, type=?, category=?, description=?, party=?, amount=?, updated_at=? WHERE id=?',
  ).run(date, type, category, desc, by, Math.round(amount), now(), req.params.id)
  res.json({ transaction: toApiTxn(db.prepare('SELECT * FROM transactions WHERE id = ?').get(req.params.id)) })
})

app.delete('/api/transactions/:id', requireAuth, (req, res) => {
  const info = db.prepare('DELETE FROM transactions WHERE id = ?').run(req.params.id)
  if (info.changes === 0) return res.status(404).json({ error: 'লেনদেন পাওয়া যায়নি' })
  res.json({ ok: true })
})

// ---------- Prayer times ----------
app.get('/api/prayer-times', (_req, res) => {
  const row = db.prepare("SELECT value FROM settings WHERE key='prayer_times'").get()
  res.json(row ? JSON.parse(row.value) : { prayers: [], jumuah: '' })
})

app.put('/api/prayer-times', requireAuth, (req, res) => {
  const { prayers, jumuah } = req.body || {}
  if (!Array.isArray(prayers)) return res.status(400).json({ error: 'নামাজের তালিকা প্রয়োজন' })
  const clean = {
    prayers: prayers.map((p) => ({
      name: String(p.name || ''),
      ar: String(p.ar || ''),
      period: String(p.period || ''),
      time: String(p.time || ''),
      note: String(p.note || ''),
    })),
    jumuah: String(jumuah || ''),
  }
  db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(
    'prayer_times',
    JSON.stringify(clean),
  )
  res.json(clean)
})

// ---------- helpers ----------
function toApiTxn(r) {
  // DB column names -> the frontend Txn shape (desc, by).
  return {
    id: r.id,
    date: r.date,
    type: r.type,
    category: r.category,
    desc: r.description,
    by: r.party,
    amount: r.amount,
  }
}

function validateTxn(b) {
  if (!b) return 'তথ্য প্রয়োজন'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date || '')) return 'সঠিক তারিখ দিন'
  if (b.type !== 'in' && b.type !== 'out') return 'ধরন নির্বাচন করুন'
  if (!b.category?.trim()) return 'খাত দিন'
  if (!b.desc?.trim()) return 'বিবরণ দিন'
  if (!b.by?.trim()) return 'উৎস/প্রাপক দিন'
  if (!(Number(b.amount) > 0)) return 'সঠিক পরিমাণ দিন'
  return null
}

// ---------- Static frontend (built via `vite build` into ../dist) ----------
app.use(express.static(DIST_DIR))
app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(DIST_DIR, 'index.html')))

const PORT = process.env.PORT || 3001
app.listen(PORT, () => console.log(`API listening on http://localhost:${PORT}`))
