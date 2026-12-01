// Who changed what in a restaurant's panel. Details are plain summaries; secrets are never logged.

import { db } from '../infra/db.js'

const RULES = [
  [/^\/pos-inventory\/moves$/, 'Inventory', (b) => `Stock ${b.type || 'change'}: ${b.qty ?? ''} × ${b.item || ''}`],
  [/^\/pos-inventory\/scan-receive$/, 'Inventory', (b) => `Received ${Array.isArray(b.lines) ? b.lines.length : 0} scanned item(s)`],
  [/^\/pos-inventory\/items$/, 'Inventory', (b) => `Added stock item ${b.name || ''}`],
  [/^\/pos-barcodes/, 'Inventory', (b) => `Barcode change on ${b.item || ''}`],
  [/^\/pos-combos/, 'Combos', (b, m) => (m === 'DELETE' ? 'Removed a combo' : `Saved combo ${b.name || ''}`.trim())],
  [/^\/pos-payment-setup\/discount-limits$/, 'Discounts', () => 'Changed discount limits per role'],
  [/^\/pos-payment-setup\/discount$/, 'Discounts', (b) => `Discounts at checkout ${b.enabled ? 'on' : 'off'}`],
  [/^\/pos-payment-setup\/details$/, 'Payments', (b) => `Updated ${b.mode || 'a payment method'} details`],
  [/^\/pos-payment-setup\/modes$/, 'Payments', (b) => `Payment methods: ${(b.modes || []).join(', ')}`],
  [/^\/pos-orders\/[^/]+\/discount$/, 'Orders', (b, m, p) => `Discount ${b.percent ?? ''}% on ${p.split('/')[2]}`],
  [/^\/pos-orders\/[^/]+\/pay$/, 'Orders', (b, m, p) => `Took payment for ${p.split('/')[2]}`],
  [/^\/pos-orders\/[^/]+\/cancel$/, 'Orders', (b, m, p) => `Cancelled ${p.split('/')[2]}: ${b.reason || ''}`],
  [/^\/pos-orders$/, 'Orders', () => 'Placed an order'],
  [/^\/pos-shift\/open$/, 'POS shift', () => 'Opened the POS shift'],
  [/^\/pos-shift\/close$/, 'POS shift', () => 'Closed the POS shift'],
  [/^\/pos-staff/, 'Staff', (b, m) => (m === 'DELETE' ? 'Removed a staff user' : `Saved staff user ${b.firstName || ''} ${b.lastName || ''}`.trim())],
  [/^\/pos-menu/, 'Menu', (b, m) => (m === 'DELETE' ? 'Removed a menu item' : `Menu change${b.name ? `: ${b.name}` : ''}`)],
  [/^\/pos-tables/, 'Tables', (b) => `Added table ${b.name || ''}`],
  [/^\/pos-branches$/, 'Branches', (b) => `Created branch ${b.name || ''}`],
  [/^\/pos-branch$/, 'Branches', () => 'Updated branch details'],
  [/^\/connections\//, 'Integrations', (b, m, p) => `${m === 'DELETE' ? 'Removed' : p.endsWith('/test') ? 'Tested' : 'Saved'} ${p.split('/')[3] || p.split('/')[2]}`],
  [/^\/team/, 'Team', (b, m) => (m === 'DELETE' ? 'Removed a team member' : b.email ? `Invited ${b.email} as ${b.role}` : 'Changed a team member')],
  [/^\/privacy/, 'Privacy', (b, m, p) => (p.includes('erase') ? 'Erased a guest’s personal data' : 'Updated privacy settings')],
  [/^\/reservations/, 'Reservations', () => 'Changed a reservation'],
  [/^\/profile$|^\/settings$/, 'Restaurant profile', () => 'Updated the restaurant profile'],
  [/^\/business-card|^\/business-id|^\/identity/, 'Business card', () => 'Updated the business card'],
]

export function describe(method, path, body = {}) {
  for (const [re, area, fn] of RULES) {
    if (re.test(path)) {
      try {
        return { area, detail: String(fn(body || {}, method, path)).slice(0, 300) }
      } catch {
        return { area, detail: `${method} ${path}` }
      }
    }
  }
  return { area: 'Other', detail: `${method} ${path}` }
}

export function recordAudit({ restaurantId, user, ip, method, path, body, action }) {
  if (!restaurantId) return
  const { area, detail } = action ? { area: action.area, detail: action.detail } : describe(method, path, body)
  db.prepare(
    `INSERT INTO tenant_audit (restaurant_id, actor_id, actor_email, action, area, detail, ip) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(restaurantId, user?.id || null, user?.email || null, method || 'ACTION', area, detail, String(ip || '').slice(0, 64))
}

export function listAudit(restaurantId, { area = '', q = '', limit = 200 } = {}) {
  const where = ['restaurant_id = ?']
  const args = [restaurantId]
  if (area) {
    where.push('area = ?')
    args.push(area)
  }
  if (q) {
    where.push('(detail LIKE ? OR actor_email LIKE ?)')
    args.push(`%${q}%`, `%${q}%`)
  }
  const rows = db
    .prepare(`SELECT id, actor_email, area, detail, ip, created_at FROM tenant_audit WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ?`)
    .all(...args, Math.min(Number(limit) || 200, 1000))
  const areas = db.prepare('SELECT DISTINCT area FROM tenant_audit WHERE restaurant_id = ? ORDER BY area').all(restaurantId).map((r) => r.area)
  return { entries: rows, areas }
}
