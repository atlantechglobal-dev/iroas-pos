import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import { createHash } from 'node:crypto'

const tmpDb = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'iroas-settings-')), 'test.db')
let db
let server
let base
let restaurantId
let bcrypt

const call = async (p, { method = 'GET', token, body } = {}) => {
  const res = await fetch(`${base}${p}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    json = null
  }
  return { status: res.status, json, text }
}

const login = async (email, password) => (await call('/api/auth/login', { method: 'POST', body: { email, password } })).json

before(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', DB_PATH: tmpDb, JWT_SECRET: 'test-jwt-secret', EMAIL_DEV_CATCHER: 'off', PUBLIC_APP_URL: 'https://app.test' })
  ;({ db } = await import('../src/infra/db.js'))
  bcrypt = (await import('bcryptjs')).default
  const { createApp } = await import('../src/app.js')
  const owner = Number(db.prepare(`INSERT INTO users (name, email, password_hash, role) VALUES ('Owner', 'owner@t.local', ?, 'owner')`).run(bcrypt.hashSync('Owner1234', 4)).lastInsertRowid)
  restaurantId = Number(db.prepare(`INSERT INTO restaurants (owner_id, name, status) VALUES (?, 'Resto', 'live')`).run(owner).lastInsertRowid)
  db.prepare(`INSERT INTO reservations (restaurant_id, guest_name, phone, guest_email, guests, date, time, status) VALUES (?, 'Thabo', '+27 82 123 4567', 'thabo@x.co', 2, '2026-01-10', '19:00', 'confirmed')`).run(restaurantId)
  db.prepare(`INSERT INTO enquiries (restaurant_id, name, email, phone, message) VALUES (?, 'Thabo', 'THABO@x.co', '0821234567', '=HYPERLINK(\"evil\")')`).run(restaurantId)
  server = createApp().listen(0)
  base = `http://127.0.0.1:${server.address().port}`
})

after(() => server?.close())

test('changing the password ends other sessions but returns a working new token', async () => {
  const first = await login('owner@t.local', 'Owner1234')
  assert.ok(first.token)
  const weak = await call('/api/auth/change-password', { method: 'POST', token: first.token, body: { currentPassword: 'Owner1234', newPassword: 'short' } })
  assert.equal(weak.status, 400)
  const wrong = await call('/api/auth/change-password', { method: 'POST', token: first.token, body: { currentPassword: 'nope', newPassword: 'NewPass123' } })
  assert.equal(wrong.status, 401)
  const ok = await call('/api/auth/change-password', { method: 'POST', token: first.token, body: { currentPassword: 'Owner1234', newPassword: 'NewPass123' } })
  assert.equal(ok.status, 200)
  assert.equal((await call('/api/auth/me', { token: first.token })).status, 401)
  assert.equal((await call('/api/auth/me', { token: ok.json.token })).status, 200)
  const sec = await call('/api/auth/security', { token: ok.json.token })
  assert.ok(sec.json.logins.some((l) => l.success && l.method === 'password'))
  assert.ok(sec.json.passwordChangedAt)
})

test('two-step sign-in: login asks for a code; only the right code signs in', async () => {
  const s = await login('owner@t.local', 'NewPass123')
  const refused = await call('/api/auth/two-factor', { method: 'PUT', token: s.token, body: { enabled: true, password: 'NewPass123' } })
  assert.equal(refused.status, 409)
  db.prepare("UPDATE users SET two_factor = 1 WHERE email = 'owner@t.local'").run()
  // email is not configured in tests, so the code cannot be sent
  const res = await call('/api/auth/login', { method: 'POST', body: { email: 'owner@t.local', password: 'NewPass123' } })
  assert.equal(res.status, 503)
  const user = db.prepare(`SELECT id FROM users WHERE email = 'owner@t.local'`).get()
  db.prepare(`INSERT INTO login_challenges (id, user_id, code_hash, expires_at) VALUES ('ch1', ?, ?, datetime('now', '+10 minutes'))`).run(user.id, createHash('sha256').update('123456').digest('hex'))
  assert.equal((await call('/api/auth/login/verify', { method: 'POST', body: { challengeId: 'ch1', code: '000000' } })).status, 401)
  const good = await call('/api/auth/login/verify', { method: 'POST', body: { challengeId: 'ch1', code: '123456' } })
  assert.equal(good.status, 200)
  assert.ok(good.json.token)
  assert.equal((await call('/api/auth/login/verify', { method: 'POST', body: { challengeId: 'ch1', code: '123456' } })).status, 401)
  db.prepare(`UPDATE users SET two_factor = 0 WHERE id = ?`).run(user.id)
})

test('team: invite → accept → roles control what members can change', async () => {
  const owner = await login('owner@t.local', 'NewPass123')
  const inv = await call('/api/restaurant/team', { method: 'POST', token: owner.token, body: { name: 'Sipho', email: 'sipho@t.local', role: 'accountant' } })
  assert.equal(inv.status, 200)
  assert.equal(inv.json.data.invite.emailed, false)
  const token = new URL(inv.json.data.invite.link).searchParams.get('token')
  assert.equal((await call(`/api/auth/invite?token=${token}`)).json.restaurant, 'Resto')
  const accepted = await call('/api/auth/accept-invite', { method: 'POST', body: { token, password: 'Sipho1234' } })
  assert.equal(accepted.status, 200)
  const acct = accepted.json.token
  assert.equal((await call('/api/restaurant', { token: acct })).json.access.role, 'accountant')
  const readOnly = await call('/api/restaurant/privacy', { method: 'PUT', token: acct, body: { retentionMonths: 12 } })
  assert.equal(readOnly.status, 403)
  assert.equal(readOnly.json.code, 'read_only')
  assert.equal((await call('/api/restaurant/privacy', { token: acct })).status, 200)

  const memberId = inv.json.data.members[0].id
  await call(`/api/restaurant/team/${memberId}`, { method: 'PATCH', token: owner.token, body: { role: 'manager' } })
  const mgr = await login('sipho@t.local', 'Sipho1234')
  const blocked = await call('/api/restaurant/team', { method: 'POST', token: mgr.token, body: { name: 'X', email: 'x@t.local', role: 'manager' } })
  assert.equal(blocked.json.code, 'owner_only')
  assert.equal((await call('/api/restaurant/privacy', { method: 'PUT', token: mgr.token, body: { retentionMonths: 24, officerEmail: 'po@resto.co.za' } })).status, 200)

  await call(`/api/restaurant/team/${memberId}`, { method: 'PATCH', token: owner.token, body: { status: 'disabled' } })
  assert.equal((await call('/api/restaurant', { token: mgr.token })).status, 401)
  assert.equal((await call('/api/auth/invite?token=' + token)).status, 404)
})

test('audit log records who changed what', async () => {
  const owner = await login('owner@t.local', 'NewPass123')
  const log = await call('/api/restaurant/audit', { token: owner.token })
  const details = log.json.data.entries.map((e) => `${e.actor_email}|${e.area}|${e.detail}`)
  assert.ok(details.some((d) => d.startsWith('sipho@t.local|Privacy')))
  assert.ok(details.some((d) => d.startsWith('owner@t.local|Team|Invited sipho@t.local')))
  assert.ok(details.some((d) => d.includes('Security|Changed password')))
})

test('POPIA: finds a guest by any phone format and erases them; CSV export is formula-safe', async () => {
  const owner = await login('owner@t.local', 'NewPass123')
  const csv = await call('/api/restaurant/data-export/enquiries.csv', { token: owner.token })
  assert.match(csv.text, /'=HYPERLINK/)
  const found = await call('/api/restaurant/privacy/search', { method: 'POST', token: owner.token, body: { query: '27821234567' } })
  assert.equal(found.json.data.counts.reservations, 1)
  assert.equal(found.json.data.counts.enquiries, 1)
  const noConfirm = await call('/api/restaurant/privacy/erase', { method: 'POST', token: owner.token, body: { query: 'thabo@x.co' } })
  assert.equal(noConfirm.status, 400)
  const erased = await call('/api/restaurant/privacy/erase', { method: 'POST', token: owner.token, body: { query: 'thabo@x.co', confirm: 'ERASE' } })
  assert.equal(erased.json.data.erased.reservations, 1)
  const row = db.prepare('SELECT guest_name, phone, guest_email FROM reservations WHERE restaurant_id = ?').get(restaurantId)
  assert.deepEqual(row, { guest_name: 'Erased guest', phone: '', guest_email: null })
  assert.equal((await call('/api/restaurant/privacy/search', { method: 'POST', token: owner.token, body: { query: '0821234567' } })).json.data.counts.enquiries, 0)
})
