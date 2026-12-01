// Delivery partner orders -> URY, through the same pickup path as website orders.
// Accepted payload (partner adapters translate into this):
//   { orderId, customer: { name, phone }, items: [{ code | sku | name, qty, notes }], notes }

import { db } from '../infra/db.js'
import { resolveUryTenant } from '../integrations/ury/uryTenant.js'
import { getUryMenu } from '../integrations/ury/uryMenu.js'
import { submitGuestOrder } from '../integrations/ury/urySelfOrdering.js'
import { markConnectionEvent, submissionIdFor } from './connections.js'

export class DeliveryOrderError extends Error {
  constructor(code, message, status = 422) {
    super(message)
    this.name = 'DeliveryOrderError'
    this.code = code
    this.status = status
  }
}

const clean = (value, max = 140) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

function menuIndex(menu) {
  const items = (menu.categories || []).flatMap((c) => c.items || [])
  return {
    items,
    byCode: new Map(items.map((i) => [String(i.code).toLowerCase(), i])),
    byName: new Map(items.map((i) => [String(i.name).toLowerCase(), i])),
  }
}

function normalize(payload, index) {
  const externalId = clean(payload?.orderId ?? payload?.order_id ?? payload?.id, 80)
  if (!externalId) throw new DeliveryOrderError('order_id_required', 'orderId is required.')
  const lines = Array.isArray(payload?.items) ? payload.items : []
  if (!lines.length) throw new DeliveryOrderError('items_required', 'items are required.')
  const unmatched = []
  const items = []
  for (const line of lines) {
    const key = clean(line?.code ?? line?.sku ?? line?.id).toLowerCase()
    const name = clean(line?.name).toLowerCase()
    const item = (key && index.byCode.get(key)) || (name && index.byName.get(name))
    const qty = Math.trunc(Number(line?.qty ?? line?.quantity ?? 1))
    if (!item) {
      unmatched.push(line?.name || line?.code || line?.sku || '?')
      continue
    }
    if (!(qty >= 1 && qty <= 20)) throw new DeliveryOrderError('invalid_qty', `Quantity for ${item.name} must be 1–20.`)
    const comment = clean(line?.notes ?? line?.comment, 200)
    items.push({ code: item.code, qty, ...(comment ? { comment } : {}) })
  }
  if (unmatched.length) {
    throw new DeliveryOrderError('unknown_items', `These items are not on the menu: ${unmatched.slice(0, 5).join(', ')}. Use the menu item code or the exact name.`)
  }
  const customer = payload?.customer || {}
  return {
    externalId,
    items,
    customerName: clean(customer.name || payload?.customerName || 'Guest', 50),
    phone: String(customer.phone || payload?.customerPhone || '').replace(/[^\d+]/g, '').slice(0, 20),
  }
}

export async function ingestDeliveryOrder(connection, payload) {
  const partner = connection.label || connection.provider
  let order
  try {
    const tenant = await resolveUryTenant(connection.restaurant_id)
    order = normalize(payload, menuIndex(await getUryMenu(tenant)))
    const done = db
      .prepare(`SELECT * FROM delivery_orders WHERE connection_id = ? AND external_id = ? AND status = 'placed'`)
      .get(connection.id, order.externalId)
    if (done) return { orderId: order.externalId, status: 'placed', invoice: done.invoice, duplicate: true }

    const result = await submitGuestOrder(tenant, {
      submissionId: submissionIdFor(connection.id, order.externalId),
      items: order.items,
      guestName: `${partner}: ${order.customerName}`.slice(0, 80),
      guestPhone: order.phone.replace(/\D/g, '').length >= 7 ? order.phone : '+27000000000',
    })
    const data = result.body?.data || {}
    const status = data.status === 'placed' ? 'placed' : data.status || result.body?.code || 'unknown'
    db.prepare(
      `INSERT INTO delivery_orders (restaurant_id, connection_id, external_id, status, invoice, payload_json, error)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (connection_id, external_id) DO UPDATE SET status = excluded.status, invoice = excluded.invoice, error = excluded.error`,
    ).run(connection.restaurant_id, connection.id, order.externalId, status, data.invoice || null, JSON.stringify(payload).slice(0, 20000), result.body?.error || null)
    markConnectionEvent(connection.id, status === 'placed' ? null : result.body?.error || status)
    return { orderId: order.externalId, status, invoice: data.invoice || null }
  } catch (err) {
    markConnectionEvent(connection.id, err.message)
    if (order?.externalId) {
      db.prepare(
        `INSERT INTO delivery_orders (restaurant_id, connection_id, external_id, status, payload_json, error) VALUES (?, ?, ?, 'failed', ?, ?)
         ON CONFLICT (connection_id, external_id) DO UPDATE SET status = 'failed', error = excluded.error`,
      ).run(connection.restaurant_id, connection.id, order.externalId, JSON.stringify(payload).slice(0, 20000), err.message)
    }
    throw err
  }
}

export function recentDeliveryOrders(restaurantId, limit = 20) {
  return db
    .prepare(
      `SELECT d.external_id, d.status, d.invoice, d.error, d.created_at, c.label, c.provider
       FROM delivery_orders d JOIN tenant_connections c ON c.id = d.connection_id
       WHERE d.restaurant_id = ? ORDER BY d.id DESC LIMIT ?`,
    )
    .all(restaurantId, limit)
    .map((r) => ({ orderId: r.external_id, status: r.status, invoice: r.invoice, error: r.error, at: r.created_at, partner: r.label || r.provider }))
}

/** Two available menu items, for the owner's "Send test order" button. */
export async function sampleDeliveryPayload(restaurantId) {
  const tenant = await resolveUryTenant(restaurantId)
  const items = menuIndex(await getUryMenu(tenant)).items.filter((i) => i.available !== false).slice(0, 2)
  if (!items.length) throw new DeliveryOrderError('menu_empty', 'Add an available item to your menu first.', 409)
  return {
    orderId: `TEST-${Date.now()}`,
    customer: { name: 'Test Customer', phone: '+27820000000' },
    items: items.map((i) => ({ code: i.code, qty: 1, notes: 'Test order from Integrations' })),
  }
}
