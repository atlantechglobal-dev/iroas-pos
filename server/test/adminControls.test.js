import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const tmpDb = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'iroas-admin-')), 'test.db')
let db
let server
let base
let restaurantId
let alerts

const call = async (p, { method = 'GET', token, body } = {}) => {
  const res = await fetch(`${base}${p}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  let json = null
  try {
    json = await res.json()
  } catch {
    json = null
  }
  return { status: res.status, json }
}
const login = async (email, password) => call('/api/auth/login', { method: 'POST', body: { email, password } })

before(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', DB_PATH: tmpDb, JWT_SECRET: 'test-jwt-secret', EMAIL_DEV_CATCHER: 'off' })
  ;({ db } = await import('../src/infra/db.js'))
  alerts = await import('../src/services/ownerAlerts.js')
  const bcrypt = (await import('bcryptjs')).default
  const { createApp } = await import('../src/app.js')
  const hash = bcrypt.hashSync('Pass12345', 4)
  db.prepare(`INSERT INTO users (name, email, password_hash, role) VALUES ('Admin', 'admin@t.local', ?, 'admin')`).run(hash)
  db.prepare(`INSERT INTO users (name, email, password_hash, role) VALUES ('Helper', 'helper@t.local', ?, 'specialist')`).run(hash)
  const owner = Number(db.prepare(`INSERT INTO users (name, email, password_hash, role) VALUES ('Owner', 'owner@t.local', ?, 'owner')`).run(hash).lastInsertRowid)
  restaurantId = Number(
    db.prepare(`INSERT INTO restaurants (owner_id, name, status, subdomain, email) VALUES (?, 'Resto', 'live', 'resto', 'hello@resto.demo')`).run(owner).lastInsertRowid,
  )
  server = createApp().listen(0)
  base = `http://127.0.0.1:${server.address().port}`
})

after(() => server?.close())

test('team alerts go to the saved alert emails, else the owner login email, never the placeholder restaurant email', async () => {
  const restaurant = () => db.prepare('SELECT * FROM restaurants WHERE id = ?').get(restaurantId)
  assert.deepEqual(alerts.ownerAlertRecipients(restaurant()), ['owner@t.local'])
  const owner = (await login('owner@t.local', 'Pass12345')).json.token
  const bad = await call('/api/restaurant/settings', { method: 'PUT', token: owner, body: { alertEmail: 'nope' } })
  assert.equal(bad.status, 400)
  const ok = await call('/api/restaurant/settings', { method: 'PUT', token: owner, body: { alertEmail: 'Manager@Resto.co.za; chef@resto.co.za' } })
  assert.equal(ok.status, 200)
  assert.deepEqual(alerts.ownerAlertRecipients(restaurant()), ['manager@resto.co.za', 'chef@resto.co.za'])
})

test('suspending a live business hides its site and blocks the owner; reactivating restores both', async () => {
  const admin = (await login('admin@t.local', 'Pass12345')).json.token
  const owner = (await login('owner@t.local', 'Pass12345')).json.token
  assert.equal((await call('/api/public/resto')).status, 200)

  const res = await call(`/api/admin/tenants/${restaurantId}/suspend`, { method: 'POST', token: admin, body: { reason: 'Payment overdue' } })
  assert.equal(res.status, 200)
  assert.equal((await call('/api/restaurant', { token: owner })).status, 401)
  const blocked = await login('owner@t.local', 'Pass12345')
  assert.equal(blocked.status, 403)
  assert.equal(blocked.json.code, 'account_suspended')
  assert.equal((await call('/api/public/resto')).status, 404)
  assert.equal((await call(`/api/admin/tenants/${restaurantId}/suspend`, { method: 'POST', token: admin })).status, 400)

  assert.equal((await call(`/api/admin/tenants/${restaurantId}/reactivate`, { method: 'POST', token: admin })).status, 200)
  assert.equal((await login('owner@t.local', 'Pass12345')).status, 200)
  assert.equal((await call('/api/public/resto')).status, 200)
  const audit = (await call('/api/admin/audit', { token: admin })).json.entries.map((e) => e.label)
  assert.ok(audit.includes('Business suspended') && audit.includes('Business reactivated'))
})

test('a turned-off staff account cannot sign in; admins cannot turn off themselves', async () => {
  const admin = (await login('admin@t.local', 'Pass12345')).json.token
  const helperSession = (await login('helper@t.local', 'Pass12345')).json.token
  const staff = (await call('/api/admin/staff', { token: admin })).json.staff
  const helper = staff.find((s) => s.email === 'helper@t.local')
  const me = staff.find((s) => s.email === 'admin@t.local')
  assert.equal((await call(`/api/admin/staff/${me.id}`, { method: 'PATCH', token: admin, body: { disabled: true } })).status, 400)
  const off = await call(`/api/admin/staff/${helper.id}`, { method: 'PATCH', token: admin, body: { disabled: true } })
  assert.equal(off.status, 200)
  assert.equal(off.json.staff.find((s) => s.id === helper.id).disabled, true)
  assert.equal((await call('/api/auth/me', { token: helperSession })).status, 401)
  assert.equal((await login('helper@t.local', 'Pass12345')).json.code, 'account_disabled')
  await call(`/api/admin/staff/${helper.id}`, { method: 'PATCH', token: admin, body: { disabled: false } })
  assert.equal((await login('helper@t.local', 'Pass12345')).status, 200)
})
