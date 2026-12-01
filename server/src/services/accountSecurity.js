// Sign-in history, email-code two-step sign-in, password change and "sign out everywhere".

import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { db } from '../infra/db.js'
import { isEmailConfigured, sendEmail } from './emailService.js'

const CODE_TTL_MIN = 10
const MAX_ATTEMPTS = 5

export class SecurityError extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.name = 'SecurityError'
    this.code = code
    this.status = status
  }
}

function clientIp(req) {
  return String(req.get?.('x-forwarded-for') || req.ip || '').split(',')[0].trim().slice(0, 64)
}

export function recordLogin(req, { userId = null, email = '', method, success, reason = null }) {
  db.prepare(
    `INSERT INTO login_events (user_id, email, method, success, reason, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(userId, String(email || '').slice(0, 200), method, success ? 1 : 0, reason, clientIp(req), String(req.get?.('user-agent') || '').slice(0, 300))
}

const hashCode = (code) => createHash('sha256').update(String(code)).digest('hex')

/** Starts a two-step sign-in: emails a 6-digit code and returns the challenge id. */
export async function startTwoFactor(user) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  const id = randomBytes(18).toString('hex')
  db.prepare(`UPDATE login_challenges SET used = 1 WHERE user_id = ? AND used = 0`).run(user.id)
  db.prepare(
    `INSERT INTO login_challenges (id, user_id, code_hash, expires_at) VALUES (?, ?, ?, datetime('now', ?))`,
  ).run(id, user.id, hashCode(code), `+${CODE_TTL_MIN} minutes`)
  await sendEmail({
    to: user.email,
    toName: user.name,
    subject: `Your IROAS sign-in code: ${code}`,
    body: `Your sign-in code is ${code}.\n\nIt expires in ${CODE_TTL_MIN} minutes. If you did not try to sign in, change your password now.`,
  })
  return { challengeId: id, email: user.email.replace(/^(.).*(@.*)$/, '$1•••$2') }
}

/** Checks a two-step code. Returns the user row, or throws. */
export function verifyTwoFactor(challengeId, code) {
  const row = db
    .prepare(`SELECT * FROM login_challenges WHERE id = ? AND used = 0 AND expires_at > datetime('now')`)
    .get(String(challengeId || ''))
  if (!row) throw new SecurityError('code_expired', 'This code has expired. Sign in again to get a new one.', 401)
  if (row.attempts >= MAX_ATTEMPTS) {
    db.prepare('UPDATE login_challenges SET used = 1 WHERE id = ?').run(row.id)
    throw new SecurityError('too_many_attempts', 'Too many wrong codes. Sign in again to get a new one.', 429)
  }
  const given = Buffer.from(hashCode(String(code || '').replace(/\D/g, '')))
  const stored = Buffer.from(row.code_hash)
  if (given.length !== stored.length || !timingSafeEqual(given, stored)) {
    db.prepare('UPDATE login_challenges SET attempts = attempts + 1 WHERE id = ?').run(row.id)
    throw new SecurityError('wrong_code', 'That code is not right. Check the email and try again.', 401)
  }
  db.prepare('UPDATE login_challenges SET used = 1 WHERE id = ?').run(row.id)
  return db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id)
}

function checkStrength(password) {
  const p = String(password || '')
  if (p.length < 8) throw new SecurityError('weak_password', 'Use at least 8 characters.')
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) throw new SecurityError('weak_password', 'Use letters and at least one number.')
}

function requirePassword(user, password) {
  if (!password || !bcrypt.compareSync(String(password), user.password_hash)) {
    throw new SecurityError('wrong_password', 'Your current password is not right.', 401)
  }
}

/** Changes the password and ends every other session. Returns the updated user row. */
export function changePassword(userId, { currentPassword, newPassword }) {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId)
  if (!user) throw new SecurityError('not_found', 'Account not found.', 404)
  requirePassword(user, currentPassword)
  checkStrength(newPassword)
  if (bcrypt.compareSync(String(newPassword), user.password_hash)) throw new SecurityError('same_password', 'Choose a password you have not used here.')
  db.prepare(
    `UPDATE users SET password_hash = ?, token_version = token_version + 1, password_changed_at = datetime('now') WHERE id = ?`,
  ).run(bcrypt.hashSync(String(newPassword), 10), userId)
  return db.prepare('SELECT * FROM users WHERE id = ?').get(userId)
}

export function signOutEverywhere(userId) {
  db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(userId)
  return db.prepare('SELECT * FROM users WHERE id = ?').get(userId)
}

export function setTwoFactor(userId, { enabled, password }) {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId)
  if (!user) throw new SecurityError('not_found', 'Account not found.', 404)
  requirePassword(user, password)
  if (enabled && !isEmailConfigured()) {
    throw new SecurityError('email_not_ready', 'Sign-in codes are sent by email, and IROAS email is not set up yet. Please contact IROAS support.', 409)
  }
  db.prepare('UPDATE users SET two_factor = ? WHERE id = ?').run(enabled ? 1 : 0, userId)
}

export function securityOverview(userId) {
  const user = db.prepare('SELECT email, two_factor, password_changed_at, created_at, google_id FROM users WHERE id = ?').get(userId)
  const logins = db
    .prepare(`SELECT method, success, reason, ip, user_agent, created_at FROM login_events WHERE user_id = ? ORDER BY id DESC LIMIT 20`)
    .all(userId)
  return {
    email: user?.email,
    twoFactor: user?.two_factor === 1,
    passwordChangedAt: user?.password_changed_at || null,
    accountCreatedAt: user?.created_at || null,
    googleLinked: Boolean(user?.google_id),
    logins: logins.map((l) => ({ ...l, success: l.success === 1 })),
  }
}
