import jwt from 'jsonwebtoken'
import { db } from '../infra/db.js'

const JWT_SECRET = process.env.JWT_SECRET

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : null

  if (!token) {
    return res.status(401).json({ error: 'Not authenticated.' })
  }

  let payload
  try {
    payload = jwt.verify(token, JWT_SECRET)
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session.' })
  }
  // Sessions issued before a password change or "sign out everywhere" carry an older version.
  const row = db.prepare('SELECT token_version, disabled FROM users WHERE id = ?').get(payload.id)
  if (!row || row.disabled === 1 || (payload.tv ?? 0) !== row.token_version) {
    return res.status(401).json({ error: 'Your session has ended. Please sign in again.' })
  }
  req.user = payload
  next()
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required.' })
  }
  next()
}

export function isPlatformStaffRole(role) {
  return role === 'admin' || role === 'specialist'
}

export function requireStaff(req, res, next) {
  if (!isPlatformStaffRole(req.user?.role)) {
    return res.status(403).json({ error: 'Platform staff access required.' })
  }
  next()
}

export function signToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, name: user.name, role: user.role, tv: user.token_version ?? 0 },
    JWT_SECRET,
    { expiresIn: '7d' },
  )
}
