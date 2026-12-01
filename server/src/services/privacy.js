// POPIA tools: Information Officer details, guest data search / export / erase, and retention.

import { db } from '../infra/db.js'
import { UryError } from '../integrations/ury/uryClient.js'

export const RETENTION_CHOICES = [0, 12, 24, 36, 60]
const ERASED = 'Erased guest'

export class PrivacyError extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.name = 'PrivacyError'
    this.code = code
    this.status = status
  }
}

const clean = (v, max = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

function readSettings(restaurantId) {
  try {
    return JSON.parse(db.prepare('SELECT settings_json FROM restaurants WHERE id = ?').get(restaurantId)?.settings_json || '{}') || {}
  } catch {
    return {}
  }
}

export function getPrivacySettings(restaurantId) {
  const p = readSettings(restaurantId).privacy || {}
  return {
    officerName: p.officerName || '',
    officerEmail: p.officerEmail || '',
    officerPhone: p.officerPhone || '',
    retentionMonths: RETENTION_CHOICES.includes(p.retentionMonths) ? p.retentionMonths : 0,
    lastRetentionRun: p.lastRetentionRun || null,
    retentionChoices: RETENTION_CHOICES,
  }
}

export function savePrivacySettings(restaurantId, input = {}) {
  const officerEmail = clean(input.officerEmail, 200)
  if (officerEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(officerEmail)) throw new PrivacyError('invalid_email', 'Enter a valid email for the Information Officer.')
  const retentionMonths = Number(input.retentionMonths)
  if (!RETENTION_CHOICES.includes(retentionMonths)) throw new PrivacyError('invalid_retention', 'Choose how long to keep guest data.')
  const settings = readSettings(restaurantId)
  settings.privacy = {
    ...(settings.privacy || {}),
    officerName: clean(input.officerName, 80),
    officerEmail,
    officerPhone: clean(input.officerPhone, 30),
    retentionMonths,
  }
  db.prepare(`UPDATE restaurants SET settings_json = ?, updated_at = datetime('now') WHERE id = ?`).run(JSON.stringify(settings), restaurantId)
  return getPrivacySettings(restaurantId)
}

/** Phone matches on the last 9 digits (works for +27 82…, 082…, 2782…); email case-insensitively. */
function matcher(query) {
  const q = clean(query, 200)
  const email = /@/.test(q) ? q.toLowerCase() : ''
  const digits = q.replace(/\D/g, '')
  const phone = !email && digits.length >= 9 ? digits.slice(-9) : ''
  if (!email && !phone) throw new PrivacyError('query_required', 'Enter the guest’s full phone number or email address.')
  return { email, phone }
}

const phoneSql = (col) => `substr(replace(replace(replace(replace(COALESCE(${col}, ''), '+', ''), ' ', ''), '-', ''), '(', ''), -9)`

function findRecords(restaurantId, { email, phone }) {
  const by = (table, cols, phoneCol, emailCol) => {
    const where = []
    const args = [restaurantId]
    if (phone && phoneCol) {
      where.push(`${phoneSql(phoneCol)} = ?`)
      args.push(phone)
    }
    if (email && emailCol) {
      where.push(`lower(${emailCol}) = ?`)
      args.push(email)
    }
    if (!where.length) return []
    return db.prepare(`SELECT ${cols} FROM ${table} WHERE restaurant_id = ? AND (${where.join(' OR ')}) ORDER BY id DESC`).all(...args)
  }
  return {
    guests: by('guests', 'id, name, phone, email, created_at', 'phone', 'email'),
    reservations: by('reservations', 'id, guest_name, phone, guest_email, date, time, guests, status, created_at', 'phone', 'guest_email'),
    enquiries: by('enquiries', 'id, name, phone, email, message, created_at', 'phone', 'email'),
    onlineOrders: by('ury_guest_orders', 'id, guest_name, guest_phone, invoice, ury_customer, created_at', 'guest_phone', null),
    orders: by('orders', 'id, public_code, guest_name, phone, email, total, created_at', 'phone', 'email'),
  }
}

async function findPosCustomers(tenant, { email, phone }) {
  if (!tenant || !phone) return []
  try {
    const rows = await tenant.client.getList('Customer', {
      fields: ['name', 'customer_name', 'mobile_number', 'email_id'],
      filters: [['mobile_number', 'like', `%${phone}`]],
      limit: 20,
    })
    return rows.filter((r) => String(r.mobile_number || '').replace(/\D/g, '').endsWith(phone))
  } catch (err) {
    if (err instanceof UryError) return []
    throw err
  }
}

export async function searchGuest(restaurantId, tenant, query) {
  const m = matcher(query)
  const records = findRecords(restaurantId, m)
  const posCustomers = await findPosCustomers(tenant, m)
  const counts = Object.fromEntries(Object.entries(records).map(([k, v]) => [k, v.length]))
  return { query: clean(query, 200), counts: { ...counts, posCustomers: posCustomers.length }, records: { ...records, posCustomers } }
}

/** Anonymises the guest everywhere IROAS holds their data, and their POS customer record. */
export async function eraseGuest(restaurantId, tenant, query) {
  const m = matcher(query)
  const found = findRecords(restaurantId, m)
  const posCustomers = await findPosCustomers(tenant, m)
  const ids = (rows) => rows.map((r) => r.id)
  const run = (sql, list) => list.length && db.prepare(sql.replace('(?)', `(${list.map(() => '?').join(',')})`)).run(...list)
  db.transaction(() => {
    run(`UPDATE guests SET name = '${ERASED}', phone = '', email = NULL, phone_key = 'erased-' || id WHERE id IN (?)`, ids(found.guests))
    run(`UPDATE reservations SET guest_name = '${ERASED}', phone = '', guest_email = NULL, notes = NULL WHERE id IN (?)`, ids(found.reservations))
    run(`UPDATE enquiries SET name = '${ERASED}', phone = NULL, email = NULL, message = '[erased]' WHERE id IN (?)`, ids(found.enquiries))
    run(`UPDATE ury_guest_orders SET guest_name = '${ERASED}', guest_phone = NULL WHERE id IN (?)`, ids(found.onlineOrders))
    run(`UPDATE orders SET guest_name = '${ERASED}', phone = '', email = NULL, address_json = NULL WHERE id IN (?)`, ids(found.orders))
    const resIds = ids(found.reservations)
    run(`DELETE FROM message_jobs WHERE status = 'queued' AND reservation_id IN (?)`, resIds)
  })()
  let posErased = 0
  const posErrors = []
  for (const c of posCustomers) {
    try {
      await tenant.client.post('frappe.client.set_value', {
        doctype: 'Customer',
        name: c.name,
        fieldname: { customer_name: `${ERASED} ${c.name.slice(-4)}`, mobile_number: '', email_id: '' },
      })
      posErased += 1
    } catch (err) {
      posErrors.push(c.name)
      if (!(err instanceof UryError)) throw err
    }
  }
  const counts = Object.fromEntries(Object.entries(found).map(([k, v]) => [k, v.length]))
  return { erased: { ...counts, posCustomers: posErased }, posErrors }
}

/** Anonymises past guest data older than each restaurant's retention period. */
export function runRetention(now = new Date()) {
  const restaurants = db.prepare(`SELECT id, settings_json FROM restaurants WHERE status != 'deleted'`).all()
  let changed = 0
  for (const r of restaurants) {
    let settings
    try {
      settings = JSON.parse(r.settings_json || '{}') || {}
    } catch {
      continue
    }
    const months = settings.privacy?.retentionMonths
    if (!RETENTION_CHOICES.includes(months) || !months) continue
    const cutoff = `-${months} months`
    changed += db
      .prepare(`UPDATE reservations SET guest_name = '${ERASED}', phone = '', guest_email = NULL, notes = NULL WHERE restaurant_id = ? AND date < date('now', ?) AND guest_name != '${ERASED}'`)
      .run(r.id, cutoff).changes
    changed += db
      .prepare(`UPDATE enquiries SET name = '${ERASED}', phone = NULL, email = NULL, message = '[erased]' WHERE restaurant_id = ? AND created_at < datetime('now', ?) AND name != '${ERASED}'`)
      .run(r.id, cutoff).changes
    changed += db
      .prepare(`UPDATE ury_guest_orders SET guest_name = '${ERASED}', guest_phone = NULL WHERE restaurant_id = ? AND created_at < datetime('now', ?) AND COALESCE(guest_name, '') != '${ERASED}'`)
      .run(r.id, cutoff).changes
    settings.privacy = { ...settings.privacy, lastRetentionRun: now.toISOString() }
    db.prepare('UPDATE restaurants SET settings_json = ? WHERE id = ?').run(JSON.stringify(settings), r.id)
  }
  return changed
}

export function startRetentionWorker({ intervalMs = 12 * 60 * 60 * 1000 } = {}) {
  const tick = () => {
    try {
      const n = runRetention()
      if (n) console.info(`[privacy] retention anonymised ${n} record(s)`)
    } catch (err) {
      console.error('[privacy] retention failed', err)
    }
  }
  setTimeout(tick, 60_000).unref?.()
  return setInterval(tick, intervalMs).unref?.()
}
