// Panel team: the owner invites managers and accountants to the restaurant's owner panel.
//   manager    — everything except team, billing, new branches, integration keys and erasing guest data
//   accountant — read-only

import { createHash, randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { db } from '../infra/db.js'
import { sendEmail } from './emailService.js'
import { appPublicUrl } from './onboardingPayment.js'

export const TEAM_ROLES = ['manager', 'accountant']
const INVITE_DAYS = 7
const OWNER_ONLY = [/^\/team(\/|$)/, /^\/pos-branches$/, /^\/connections\//, /^\/privacy\/erase/, /^\/billing/, /^\/launch$/]

export class TeamError extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.name = 'TeamError'
    this.code = code
    this.status = status
  }
}

const hashToken = (token) => createHash('sha256').update(String(token)).digest('hex')
const clean = (v, max = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

/** The restaurant a signed-in user works on, and their role in it. */
export function accessFor(userId) {
  const owned = db.prepare('SELECT id FROM restaurants WHERE owner_id = ?').get(userId)
  if (owned) return { restaurantId: owned.id, role: 'owner' }
  const member = db.prepare(`SELECT restaurant_id, role FROM restaurant_members WHERE user_id = ? AND status = 'active'`).get(userId)
  return member ? { restaurantId: member.restaurant_id, role: member.role } : null
}

export function restaurantForUser(userId) {
  const access = accessFor(userId)
  return access ? db.prepare('SELECT * FROM restaurants WHERE id = ?').get(access.restaurantId) : undefined
}

/** Express middleware: blocks writes the member's role does not allow. `prefix` maps the router's paths. */
export function teamWriteGuard(prefix = '') {
  return (req, res, next) => {
    const access = accessFor(req.user?.id)
    req.access = access
    if (!access || access.role === 'owner' || req.method === 'GET' || req.method === 'HEAD') return next()
    if (access.role === 'accountant') {
      return res.status(403).json({ success: false, code: 'read_only', error: 'You have read-only access. Ask the owner to make this change.' })
    }
    const path = `${prefix}${req.path}`
    if (OWNER_ONLY.some((re) => re.test(path))) {
      return res.status(403).json({ success: false, code: 'owner_only', error: 'Only the restaurant owner can do this.' })
    }
    return next()
  }
}

export function listTeam(restaurantId) {
  const owner = db
    .prepare(`SELECT u.id, u.name, u.email FROM restaurants r JOIN users u ON u.id = r.owner_id WHERE r.id = ?`)
    .get(restaurantId)
  const members = db
    .prepare(
      `SELECT m.id, m.role, m.status, m.invite_expires_at, m.created_at, u.id AS user_id, u.name, u.email,
              (SELECT MAX(created_at) FROM login_events l WHERE l.user_id = u.id AND l.success = 1) AS last_sign_in
       FROM restaurant_members m JOIN users u ON u.id = m.user_id
       WHERE m.restaurant_id = ? ORDER BY m.created_at`,
    )
    .all(restaurantId)
  return {
    owner: owner ? { name: owner.name, email: owner.email, role: 'owner' } : null,
    members: members.map((m) => ({
      id: m.id,
      name: m.name,
      email: m.email,
      role: m.role,
      status: m.status === 'invited' && m.invite_expires_at && new Date(`${m.invite_expires_at}Z`) < new Date() ? 'expired' : m.status,
      invitedAt: m.created_at,
      lastSignIn: m.last_sign_in,
    })),
    roles: TEAM_ROLES,
  }
}

async function sendInvite(restaurant, member, token) {
  const link = `${appPublicUrl()}/accept-invite?token=${token}`
  try {
    await sendEmail({
      to: member.email,
      toName: member.name,
      subject: `You're invited to manage ${restaurant.name} on IROAS`,
      body: `Hi ${member.name},\n\n${restaurant.name} has invited you to its IROAS panel as ${member.role === 'manager' ? 'a manager' : 'an accountant'}.\n\nSet your password and sign in here (the link works for ${INVITE_DAYS} days):\n${link}\n\nIf you were not expecting this, you can ignore this email.`,
    })
    return { link, emailed: true }
  } catch (err) {
    console.warn('[team] invite email failed', err.message)
    return { link, emailed: false }
  }
}

function newInviteToken(memberId) {
  const token = randomBytes(24).toString('hex')
  db.prepare(
    `UPDATE restaurant_members SET invite_token_hash = ?, invite_expires_at = datetime('now', ?), updated_at = datetime('now') WHERE id = ?`,
  ).run(hashToken(token), `+${INVITE_DAYS} days`, memberId)
  return token
}

export async function inviteMember(restaurant, inviterId, input = {}) {
  const name = clean(input.name, 80)
  const email = clean(input.email, 200).toLowerCase()
  const role = TEAM_ROLES.includes(input.role) ? input.role : null
  if (name.length < 2) throw new TeamError('name_required', 'Enter their name.')
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new TeamError('invalid_email', 'Enter a valid email address.')
  if (!role) throw new TeamError('invalid_role', 'Choose a role.')
  if (db.prepare('SELECT 1 FROM users WHERE lower(email) = ?').get(email)) {
    throw new TeamError('email_taken', 'This email already has an IROAS account. Invite a different email address.', 409)
  }
  const userId = Number(
    db
      .prepare(`INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'owner')`)
      .run(name, email, bcrypt.hashSync(randomBytes(24).toString('hex'), 10)).lastInsertRowid,
  )
  const memberId = Number(
    db.prepare(`INSERT INTO restaurant_members (restaurant_id, user_id, role, status, invited_by) VALUES (?, ?, ?, 'invited', ?)`).run(restaurant.id, userId, role, inviterId)
      .lastInsertRowid,
  )
  const invite = await sendInvite(restaurant, { name, email, role }, newInviteToken(memberId))
  return { ...listTeam(restaurant.id), invite }
}

function ownMember(restaurantId, memberId) {
  const row = db
    .prepare(`SELECT m.*, u.name, u.email FROM restaurant_members m JOIN users u ON u.id = m.user_id WHERE m.id = ? AND m.restaurant_id = ?`)
    .get(Number(memberId), restaurantId)
  if (!row) throw new TeamError('not_found', 'Team member not found.', 404)
  return row
}

export async function resendInvite(restaurant, memberId) {
  const member = ownMember(restaurant.id, memberId)
  if (member.status === 'active') throw new TeamError('already_active', 'This person has already joined.')
  const invite = await sendInvite(restaurant, member, newInviteToken(member.id))
  return { ...listTeam(restaurant.id), invite }
}

export function updateMember(restaurantId, memberId, input = {}) {
  const member = ownMember(restaurantId, memberId)
  if (input.role !== undefined) {
    if (!TEAM_ROLES.includes(input.role)) throw new TeamError('invalid_role', 'Choose a role.')
    db.prepare(`UPDATE restaurant_members SET role = ?, updated_at = datetime('now') WHERE id = ?`).run(input.role, member.id)
  }
  if (input.status !== undefined) {
    if (!['active', 'disabled'].includes(input.status)) throw new TeamError('invalid_status', 'Choose active or disabled.')
    if (member.status === 'invited' && input.status === 'active') throw new TeamError('not_joined', 'They have not accepted the invite yet.')
    db.prepare(`UPDATE restaurant_members SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(input.status, member.id)
    db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(member.user_id)
  }
  return listTeam(restaurantId)
}

export function removeMember(restaurantId, memberId) {
  const member = ownMember(restaurantId, memberId)
  db.transaction(() => {
    db.prepare('DELETE FROM restaurant_members WHERE id = ?').run(member.id)
    db.prepare('DELETE FROM users WHERE id = ? AND id NOT IN (SELECT owner_id FROM restaurants)').run(member.user_id)
  })()
  return listTeam(restaurantId)
}

function pendingInvite(token) {
  const row = db
    .prepare(
      `SELECT m.*, u.name, u.email, r.name AS restaurant_name FROM restaurant_members m
       JOIN users u ON u.id = m.user_id JOIN restaurants r ON r.id = m.restaurant_id
       WHERE m.invite_token_hash = ? AND m.status = 'invited' AND m.invite_expires_at > datetime('now')`,
    )
    .get(hashToken(String(token || '')))
  if (!row) throw new TeamError('invite_invalid', 'This invite link has expired or was already used. Ask the owner to send a new one.', 404)
  return row
}

export function describeInvite(token) {
  const row = pendingInvite(token)
  return { name: row.name, email: row.email, role: row.role, restaurant: row.restaurant_name }
}

/** Sets the invited person's password and activates them. Returns the user row. */
export function acceptInvite(token, password) {
  const row = pendingInvite(token)
  const p = String(password || '')
  if (p.length < 8 || !/[A-Za-z]/.test(p) || !/\d/.test(p)) throw new TeamError('weak_password', 'Use at least 8 characters with letters and a number.')
  db.transaction(() => {
    db.prepare(`UPDATE users SET password_hash = ?, password_changed_at = datetime('now') WHERE id = ?`).run(bcrypt.hashSync(p, 10), row.user_id)
    db.prepare(
      `UPDATE restaurant_members SET status = 'active', invite_token_hash = NULL, invite_expires_at = NULL, updated_at = datetime('now') WHERE id = ?`,
    ).run(row.id)
  })()
  return db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id)
}
