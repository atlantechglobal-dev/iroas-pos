// Daily IROAS database backups, and a restaurant's own data export (CSV / JSON).

import fs from 'node:fs'
import path from 'node:path'
import { db } from '../infra/db.js'

const KEEP_DAYS = 14

function backupDir() {
  const dbFile = db.name
  return path.join(path.dirname(dbFile), 'backups')
}

/** Online SQLite backup (safe while the app runs). Keeps the newest KEEP_DAYS files. */
export async function backupDatabase(now = new Date()) {
  const dir = backupDir()
  fs.mkdirSync(dir, { recursive: true })
  const stamp = now.toISOString().slice(0, 10)
  const file = path.join(dir, `iroas-${stamp}.db`)
  await db.backup(file)
  const files = fs.readdirSync(dir).filter((f) => /^iroas-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort()
  for (const old of files.slice(0, Math.max(0, files.length - KEEP_DAYS))) fs.rmSync(path.join(dir, old), { force: true })
  return file
}

export function backupStatus() {
  const dir = backupDir()
  if (!fs.existsSync(dir)) return { last: null, count: 0, keepDays: KEEP_DAYS }
  const files = fs.readdirSync(dir).filter((f) => /^iroas-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort()
  const last = files.at(-1)
  return { last: last ? fs.statSync(path.join(dir, last)).mtime.toISOString() : null, count: files.length, keepDays: KEEP_DAYS }
}

export function startBackupWorker({ intervalMs = 24 * 60 * 60 * 1000 } = {}) {
  const tick = async () => {
    try {
      const file = await backupDatabase()
      console.info(`[backup] saved ${path.basename(file)}`)
    } catch (err) {
      console.error('[backup] failed', err)
    }
  }
  const status = backupStatus()
  const stale = !status.last || Date.now() - new Date(status.last).getTime() > intervalMs
  if (stale) setTimeout(tick, 120_000).unref?.()
  return setInterval(tick, intervalMs).unref?.()
}

export const EXPORTS = {
  reservations: { label: 'Reservations', sql: `SELECT date, time, guest_name, phone, guest_email, guests, status, notes, created_at FROM reservations WHERE restaurant_id = ? ORDER BY date DESC, time DESC` },
  guests: { label: 'Guests', sql: `SELECT name, phone, email, created_at FROM guests WHERE restaurant_id = ? ORDER BY created_at DESC` },
  enquiries: { label: 'Enquiries', sql: `SELECT name, phone, email, message, created_at FROM enquiries WHERE restaurant_id = ? ORDER BY created_at DESC` },
  'online-orders': { label: 'Online orders', sql: `SELECT invoice, status, guest_name, guest_phone, ury_table AS table_name, created_at FROM ury_guest_orders WHERE restaurant_id = ? ORDER BY created_at DESC` },
  'delivery-orders': { label: 'Delivery orders', sql: `SELECT external_id AS partner_order, status, invoice, error, created_at FROM delivery_orders WHERE restaurant_id = ? ORDER BY created_at DESC` },
  audit: { label: 'Audit log', sql: `SELECT created_at, actor_email, area, detail FROM tenant_audit WHERE restaurant_id = ? ORDER BY id DESC LIMIT 5000` },
}

export function exportCounts(restaurantId) {
  return Object.fromEntries(
    Object.entries(EXPORTS).map(([key, def]) => [key, { label: def.label, rows: db.prepare(`SELECT COUNT(*) AS n FROM (${def.sql})`).get(restaurantId).n }]),
  )
}

function csvCell(value) {
  const text = value == null ? '' : String(value)
  // Spreadsheet formula injection: prefix risky leading characters.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function exportCsv(restaurantId, key) {
  const def = EXPORTS[key]
  if (!def) return null
  const rows = db.prepare(def.sql).all(restaurantId)
  const cols = rows[0] ? Object.keys(rows[0]) : def.sql.match(/SELECT (.*?) FROM/s)[1].split(',').map((c) => c.trim().split(/\s+AS\s+/i).pop())
  return [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\r\n')
}

const SECRET_KEYS = /token|secret|password|passphrase|apikey|api_key|accesstoken|privatekey|merchantkey/i

function stripSecrets(value) {
  if (Array.isArray(value)) return value.map(stripSecrets)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([k]) => !SECRET_KEYS.test(k)).map(([k, v]) => [k, stripSecrets(v)]))
  }
  return typeof value === 'string' && value.startsWith('data:') ? '[image]' : value
}

export function exportJson(restaurantId) {
  const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(restaurantId)
  let settings = {}
  try {
    settings = JSON.parse(restaurant?.settings_json || '{}')
  } catch {
    settings = {}
  }
  const { settings_json: _s, logo_data_url: _l, ...profile } = restaurant || {}
  const data = { exportedAt: new Date().toISOString(), profile, settings: stripSecrets(settings) }
  for (const [key, def] of Object.entries(EXPORTS)) data[key] = db.prepare(def.sql).all(restaurantId)
  data.integrations = db
    .prepare('SELECT kind, provider, label, config_json, status, enabled, created_at FROM tenant_connections WHERE restaurant_id = ?')
    .all(restaurantId)
    .map((c) => ({ ...c, config: stripSecrets(JSON.parse(c.config_json || '{}')), config_json: undefined }))
  return data
}
