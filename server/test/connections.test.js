import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const tmpDb = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'iroas-connections-')), 'test.db')
let db
let mod
let box
let pay
let server
let base
let ownerToken
let restaurantId

before(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', DB_PATH: tmpDb, JWT_SECRET: 'test-jwt-secret', PUBLIC_API_URL: 'https://api.test' })
  ;({ db } = await import('../src/infra/db.js'))
  mod = await import('../src/services/connections.js')
  box = await import('../src/services/secretBox.js')
  pay = await import('../src/services/paymentDetails.js')
  const { signToken } = await import('../src/middleware/auth.js')
  const { createApp } = await import('../src/app.js')
  const owner = Number(db.prepare(`INSERT INTO users (name, email, password_hash, role) VALUES ('o', 'o@t.local', 'x', 'owner')`).run().lastInsertRowid)
  restaurantId = Number(db.prepare(`INSERT INTO restaurants (owner_id, name, status) VALUES (?, 'Resto', 'live')`).run(owner).lastInsertRowid)
  ownerToken = signToken({ id: owner, email: 'o@t.local', name: 'o', role: 'owner' })
  server = createApp().listen(0)
  base = `http://127.0.0.1:${server.address().port}`
})

after(() => server?.close())

test('secretBox seals and opens, and refuses tampered data', () => {
  const sealed = box.sealSecret({ key: 'sk_live_12345678' })
  assert.ok(!sealed.includes('sk_live'))
  assert.deepEqual(box.openSecret(sealed), { key: 'sk_live_12345678' })
  const parts = sealed.split('.')
  parts[3] = Buffer.from('tampered').toString('base64')
  assert.equal(box.openSecret(parts.join('.')), null)
  assert.equal(box.maskSecret('sk_live_12345678'), '••••5678')
})

test('saving a gateway keeps secrets encrypted, masked, and kept when left blank', () => {
  mod.saveConnection(restaurantId, 'payment_gateway', 'yoco', { config: { publicKey: 'pk_1' }, secrets: { secretKey: 'sk_live_abcd9999' } })
  const row = db.prepare(`SELECT * FROM tenant_connections WHERE provider = 'yoco'`).get()
  assert.ok(!row.secret_enc.includes('abcd9999'))
  mod.saveConnection(restaurantId, 'payment_gateway', 'yoco', { config: { publicKey: 'pk_2' }, secrets: { secretKey: '' } })
  const yoco = mod.listConnections(restaurantId).groups.find((g) => g.kind === 'payment_gateway').providers.find((p) => p.id === 'yoco')
  assert.equal(yoco.connection.config.publicKey, 'pk_2')
  assert.equal(yoco.connection.secrets.secretKey, '••••9999')
  assert.throws(() => mod.saveConnection(restaurantId, 'payment_gateway', 'ozow', { config: {} }), /site code/i)
  assert.throws(() => mod.saveConnection(restaurantId, 'directory', 'yelp', {}), /coming soon/i)
})

test('delivery partners get a webhook URL; custom partners need a name', () => {
  const view = mod.saveConnection(restaurantId, 'delivery', 'uber_eats', { config: { storeId: 'S1' } })
  const uber = view.groups.find((g) => g.kind === 'delivery').providers.find((p) => p.id === 'uber_eats')
  assert.match(uber.connection.webhookUrl, /^https:\/\/api\.test\/api\/webhooks\/delivery\/[a-f0-9]{48}$/)
  assert.equal(uber.connection.status, 'waiting')
  assert.throws(() => mod.saveConnection(restaurantId, 'delivery', 'custom', { label: '' }), /name/)
  const custom = mod.saveConnection(restaurantId, 'delivery', 'custom', { label: 'Pick n Pay asap!', config: {} })
  assert.ok(custom.groups.find((g) => g.kind === 'delivery').providers.some((p) => p.id === 'custom-pick-n-pay-asap'))
})

test('webhook: unknown token is 404, switched-off partner is 409', async () => {
  let res = await fetch(`${base}/api/webhooks/delivery/${'a'.repeat(48)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
  assert.equal(res.status, 404)
  mod.saveConnection(restaurantId, 'delivery', 'mr_d', { config: { storeId: 'M1' }, enabled: false })
  const token = db.prepare(`SELECT webhook_token FROM tenant_connections WHERE provider = 'mr_d'`).get().webhook_token
  res = await fetch(`${base}/api/webhooks/delivery/${token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
  assert.equal(res.status, 409)
})

test('owner API never returns raw secrets', async () => {
  const res = await fetch(`${base}/api/restaurant/connections`, { headers: { Authorization: `Bearer ${ownerToken}` } })
  const text = await res.text()
  assert.equal(res.status, 200)
  assert.ok(!text.includes('abcd9999'))
  assert.ok(text.includes('••••9999'))
})

test('payment details: EFT validation and guest options follow enabled methods', () => {
  assert.throws(() => pay.savePaymentDetails(restaurantId, 'EFT', { kind: 'eft', bankName: 'FNB', accountHolder: 'Resto', accountNumber: '12', branchCode: '250655' }), /account number/)
  pay.savePaymentDetails(restaurantId, 'EFT', { kind: 'eft', bankName: 'FNB', accountHolder: 'Resto', accountNumber: '62000000001', branchCode: '250655' })
  assert.throws(() => pay.savePaymentDetails(restaurantId, 'SnapScan', { kind: 'qr' }), /QR/)
  pay.savePaymentDetails(restaurantId, 'SnapScan', { kind: 'qr', paymentLink: 'https://pos.snapscan.io/qr/abc' })
  pay.rememberEnabledModes(restaurantId, ['Cash', 'EFT'])
  const settings = JSON.parse(db.prepare('SELECT settings_json FROM restaurants WHERE id = ?').get(restaurantId).settings_json)
  const options = pay.guestPaymentOptions(settings)
  assert.deepEqual(options.map((o) => o.mode), ['EFT'])
  assert.equal(options[0].branchCode, '250655')
  assert.equal(pay.defaultKind('SnapScan'), 'qr')
  assert.equal(pay.defaultKind('Cash', 'Cash'), 'cash')
})
