// Billing & plan for a restaurant: its plan, payments made to IROAS, invoices, and plan change requests.

import { db } from '../infra/db.js'
import { getPlan, listPlans } from './platformAdminService.js'
import { createNotification } from './identityService.js'

export class BillingError extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.name = 'BillingError'
    this.code = code
    this.status = status
  }
}

function readRestaurant(restaurantId) {
  const r = db.prepare('SELECT id, name, plan, email, address, city, country, settings_json, launched_at FROM restaurants WHERE id = ?').get(restaurantId)
  let settings = {}
  try {
    settings = JSON.parse(r?.settings_json || '{}') || {}
  } catch {
    settings = {}
  }
  return { restaurant: r, settings }
}

function invoiceNumber(restaurantId, payment) {
  const date = String(payment.paidAt || '').slice(0, 10).replace(/-/g, '')
  return `IROAS-${date || 'PENDING'}-${String(restaurantId).padStart(4, '0')}`
}

export function billingOverview(restaurantId) {
  const { restaurant, settings } = readRestaurant(restaurantId)
  const planKey = String(settings.onboardingPayment?.plan || restaurant?.plan || 'starter').toLowerCase()
  const plan = getPlan(planKey) || { id: planKey, name: restaurant?.plan || planKey, priceZar: 0, billing: '', features: [] }
  const p = settings.onboardingPayment
  const payments = p
    ? [
        {
          id: 'onboarding',
          description: `${plan.name} plan — launch`,
          amount: Number(p.amount) || plan.priceZar || 0,
          currency: p.currency || 'ZAR',
          status: p.paid ? 'paid' : p.pending ? 'pending' : p.cancelledAt ? 'cancelled' : 'unpaid',
          date: p.paidAt || p.createdAt || null,
          reference: p.reference || null,
          method: p.method || null,
          invoice: p.paid ? invoiceNumber(restaurantId, p) : null,
        },
      ]
    : []
  return {
    plan,
    plans: listPlans(),
    liveSince: restaurant?.launched_at || null,
    payments,
    planRequest: settings.planRequest || null,
  }
}

export function requestPlanChange(restaurantId, user, input = {}) {
  const plan = getPlan(input.planId)
  if (!plan) throw new BillingError('invalid_plan', 'Choose a plan.')
  const { restaurant, settings } = readRestaurant(restaurantId)
  const note = String(input.note || '').replace(/\s+/g, ' ').trim().slice(0, 500)
  settings.planRequest = { planId: plan.id, planName: plan.name, note, requestedAt: new Date().toISOString(), by: user?.email || '' }
  db.prepare(`UPDATE restaurants SET settings_json = ?, updated_at = datetime('now') WHERE id = ?`).run(JSON.stringify(settings), restaurantId)
  for (const admin of db.prepare(`SELECT id FROM users WHERE role = 'admin'`).all()) {
    createNotification({
      userId: admin.id,
      type: 'billing',
      title: `Plan change request: ${restaurant.name}`,
      body: `${restaurant.name} asked to move to ${plan.name}.${note ? ` Note: ${note}` : ''}`,
      meta: { restaurantId, planId: plan.id },
    })
  }
  return billingOverview(restaurantId)
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** Printable HTML invoice for a paid payment. */
export function invoiceHtml(restaurantId, paymentId) {
  const overview = billingOverview(restaurantId)
  const pay = overview.payments.find((p) => p.id === paymentId && p.status === 'paid')
  if (!pay) throw new BillingError('not_found', 'Invoice not found.', 404)
  const { restaurant } = readRestaurant(restaurantId)
  const money = (n) => `R ${Number(n || 0).toFixed(2)}`
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(pay.invoice)}</title>
<style>body{font-family:Arial,sans-serif;color:#17171a;max-width:720px;margin:40px auto;padding:0 24px}h1{font-size:22px;margin:0}
.row{display:flex;justify-content:space-between;gap:24px;margin:24px 0}table{width:100%;border-collapse:collapse;margin-top:24px}
th,td{text-align:left;padding:10px 0;border-bottom:1px solid #ece8df}td.num,th.num{text-align:right}.muted{color:#6f6d68;font-size:13px}
.total{font-size:18px;font-weight:700}@media print{button{display:none}}</style></head><body>
<div class="row"><div><h1>Tax invoice</h1><p class="muted">${esc(pay.invoice)}</p></div><div style="text-align:right"><strong>IROAS</strong><p class="muted">Atlantech Global Solutions</p></div></div>
<div class="row"><div><p class="muted">Billed to</p><strong>${esc(restaurant.name)}</strong><p class="muted">${esc([restaurant.address, restaurant.city, restaurant.country].filter(Boolean).join(', '))}</p></div>
<div style="text-align:right"><p class="muted">Date</p><strong>${esc(String(pay.date || '').slice(0, 10))}</strong><p class="muted">Reference ${esc(pay.reference || '—')}</p></div></div>
<table><thead><tr><th>Description</th><th class="num">Amount</th></tr></thead><tbody><tr><td>${esc(pay.description)}</td><td class="num">${money(pay.amount)}</td></tr></tbody>
<tfoot><tr><td class="total">Total paid</td><td class="num total">${money(pay.amount)}</td></tr></tfoot></table>
<p class="muted">Paid by ${esc(pay.method || 'card')}. Thank you for choosing IROAS.</p>
<button onclick="window.print()" style="margin-top:24px;padding:10px 18px;border-radius:999px;border:1px solid #ece8df;background:#8bc53f;font-weight:700;cursor:pointer">Print or save as PDF</button>
</body></html>`
}
