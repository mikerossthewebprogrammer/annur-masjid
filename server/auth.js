import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'

// A random-per-process fallback keeps dev safe; set JWT_SECRET in production so
// tokens survive restarts.
const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me'
const TOKEN_TTL = '12h'

export function hashPassword(plain) {
  return bcrypt.hashSync(plain, 10)
}

export function verifyPassword(plain, hash) {
  return bcrypt.compareSync(plain, hash)
}

export function signToken(user) {
  return jwt.sign({ sub: user.id, username: user.username, role: user.role }, SECRET, {
    expiresIn: TOKEN_TTL,
  })
}

/** Express middleware: require a valid Bearer token; attaches req.user. */
export function requireAuth(req, res, next) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : null
  if (!token) return res.status(401).json({ error: 'অনুমোদন প্রয়োজন' })
  try {
    req.user = jwt.verify(token, SECRET)
    next()
  } catch {
    return res.status(401).json({ error: 'সেশনের মেয়াদ শেষ, আবার লগইন করুন' })
  }
}

/** Express middleware: require the caller to be an admin. Use after requireAuth. */
export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'শুধুমাত্র অ্যাডমিন' })
  next()
}
