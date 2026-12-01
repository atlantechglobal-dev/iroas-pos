import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const tmpDb = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'iroas-messaging-')), 'test.db')
let conn
let msg
let restaurantId
let otherId

before(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', DB_PATH: tmpDb, JWT_SECRET: 'test-jwt-secret', EMAIL_DEV_CATCHER: 'off' })
  const { db } = await import('../src/infra/db.js')
  conn = await import('../src/services/connections.js')
  msg = await import('../src/services/restaurantMessaging.js')
  const owner = Number(db.prepare(`INSERT INTO users (name, email, password_hash, role) VALUES ('o', 'o@t.local', 'x', 'owner')`).run().lastInsertRowid)
  restaurantId = Number(db.prepare(`INSERT INTO restaurants (owner_id, name, status) VALUES (?, 'Resto', 'live')`).run(owner).lastInsertRowid)
  otherId = Number(db.prepare(`INSERT INTO restaurants (owner_id, name, status) VALUES (?, 'Other', 'live')`).run(owner).lastInsertRowid)
})

test('no own account: nothing to use, and the test button explains what to do', async () => {
  assert.equal(msg.restaurantEmailAccount(restaurantId), null)
  assert.equal(msg.restaurantWhatsAppAccount(restaurantId), null)
  await assert.rejects(() => msg.sendMessagingTest(restaurantId, 'gmail', { to: 'a@b.co' }), /Save and switch on/)
  await assert.rejects(() => msg.sendMessagingTest(restaurantId, 'whatsapp', { to: '27821234567' }), /Save your WhatsApp/)
})

test('validation: bad email, port and phone number ID are refused', () => {
  assert.throws(() => conn.saveConnection(restaurantId, 'messaging', 'gmail', { config: { email: 'nope' }, secrets: { appPassword: 'x' } }), /valid email/)
  assert.throws(
    () => conn.saveConnection(restaurantId, 'messaging', 'smtp', { config: { host: 'mail.x.co', port: 'abc', username: 'u', fromEmail: 'a@x.co' }, secrets: { password: 'p' } }),
    /port/,
  )
  assert.throws(() => conn.saveConnection(restaurantId, 'messaging', 'whatsapp', { config: { phoneNumberId: '+27 82' }, secrets: { accessToken: 't' } }), /phone number ID/)
})

test('gmail maps to Gmail SMTP over SSL with the app password (spaces removed)', () => {
  conn.saveConnection(restaurantId, 'messaging', 'gmail', { config: { email: 'resto@gmail.com', fromName: 'Resto' }, secrets: { appPassword: 'abcd efgh ijkl mnop' } })
  const acc = msg.restaurantEmailAccount(restaurantId)
  assert.deepEqual(
    { host: acc.host, port: acc.port, secure: acc.secure, user: acc.user, pass: acc.pass, from: acc.fromEmail },
    { host: 'smtp.gmail.com', port: 465, secure: true, user: 'resto@gmail.com', pass: 'abcdefghijklmnop', from: 'resto@gmail.com' },
  )
  assert.equal(msg.restaurantEmailAccount(otherId), null)
})

test('ZeptoMail wins over Gmail when both are on; switching it off falls back to Gmail', () => {
  conn.saveConnection(restaurantId, 'messaging', 'zeptomail', { config: { fromEmail: 'hello@resto.co.za' }, secrets: { apiToken: 'tok' } })
  assert.equal(msg.restaurantEmailAccount(restaurantId).provider, 'zeptomail')
  conn.saveConnection(restaurantId, 'messaging', 'zeptomail', { config: { fromEmail: 'hello@resto.co.za' }, secrets: {}, enabled: false })
  assert.equal(msg.restaurantEmailAccount(restaurantId).fromEmail, 'resto@gmail.com')
})

test('SMTP account really delivers the test email (local SMTP server)', async () => {
  const net = await import('node:net')
  const received = { from: '', to: [], data: '' }
  const server = net.createServer((socket) => {
    let inData = false
    let buffer = ''
    socket.write('220 test ESMTP\r\n')
    socket.on('data', (chunk) => {
      buffer += chunk.toString()
      let idx
      while ((idx = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, idx)
        buffer = buffer.slice(idx + 2)
        if (inData) {
          if (line === '.') {
            inData = false
            socket.write('250 queued\r\n')
          } else received.data += `${line}\n`
          continue
        }
        const cmd = line.slice(0, 4).toUpperCase()
        if (cmd === 'EHLO' || cmd === 'HELO') socket.write('250-test\r\n250 AUTH PLAIN LOGIN\r\n')
        else if (cmd === 'AUTH') socket.write('235 ok\r\n')
        else if (cmd === 'MAIL') (received.from = line), socket.write('250 ok\r\n')
        else if (cmd === 'RCPT') received.to.push(line), socket.write('250 ok\r\n')
        else if (cmd === 'DATA') (inData = true), socket.write('354 go\r\n')
        else if (cmd === 'QUIT') socket.end('221 bye\r\n')
        else socket.write('250 ok\r\n')
      }
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = String(server.address().port)
  try {
    conn.saveConnection(otherId, 'messaging', 'smtp', {
      config: { host: '127.0.0.1', port, username: 'user', fromEmail: 'bookings@other.co.za', fromName: 'Other Bistro' },
      secrets: { password: 'pw' },
    })
    const res = await msg.sendMessagingTest(otherId, 'smtp', { to: 'guest@example.com', restaurantName: 'Other Bistro' })
    assert.equal(res.sentTo, 'guest@example.com')
    assert.match(received.from, /bookings@other\.co\.za/)
    assert.match(received.to.join(), /guest@example\.com/)
    assert.match(received.data, /Subject: Test email from Other Bistro/)
    await msg.sendGuestEmail(otherId, { to: 'g2@example.com', subject: 'Booking confirmed', body: 'See you at 7' })
    assert.match(received.to.join(), /g2@example\.com/)
  } finally {
    server.close()
  }
})

test('WhatsApp account carries the restaurant templates; missing template is skipped, not sent', async () => {
  conn.saveConnection(restaurantId, 'messaging', 'whatsapp', { config: { phoneNumberId: '1234567890', bookingTemplate: 'booking_ok' }, secrets: { accessToken: 'EAAB' } })
  const acc = msg.restaurantWhatsAppAccount(restaurantId)
  assert.equal(acc.templates.bookingConfirmation, 'booking_ok')
  const res = await msg.sendGuestWhatsApp(restaurantId, 'orderConfirmation', '27821234567', ['x'])
  assert.deepEqual(res, { skipped: true, reason: 'no_template' })
})
