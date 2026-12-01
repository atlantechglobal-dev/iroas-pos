// Payment methods and the checkout discount switch live on the mapped POS Profile.

import { UryError } from './uryClient.js'
import { PosEditError, cleanText, rethrowPosEdit } from './posEditError.js'

const HIDDEN_MODES = new Set(['UPI'])
export const SUGGESTED_MODES = ['Cash', 'Credit Card', 'EFT', 'SnapScan', 'Zapper']
const MODE_NAME_RE = /^[\p{L}\p{N} &()./-]{2,60}$/u

async function loadProfile(tenant) {
  return (await tenant.client.getDoc('POS Profile', tenant.posProfile)).docs[0]
}

async function discountedOrders(tenant) {
  try {
    const rows = await tenant.client.getList('POS Invoice', {
      fields: ['name', 'customer', 'posting_date', 'additional_discount_percentage', 'discount_amount', 'grand_total', 'currency'],
      filters: [
        ['restaurant', '=', tenant.uryRestaurant],
        ['docstatus', '=', 1],
        ['discount_amount', '>', 0],
      ],
      orderBy: 'creation desc',
      limit: 20,
    })
    return rows.map((row) => ({
      id: row.name,
      customer: row.customer || '',
      date: row.posting_date || '',
      percent: Number(row.additional_discount_percentage) || 0,
      amount: Number(row.discount_amount) || 0,
      total: Number(row.grand_total) || 0,
      currency: row.currency || '',
    }))
  } catch (err) {
    if (err instanceof UryError && (err.code === 'forbidden' || err.code === 'not_found')) return []
    throw err
  }
}

export const DISCOUNT_ROLES = ['URY Cashier', 'URY Captain', 'URY Manager']

async function discountLimits(tenant) {
  try {
    const body = await tenant.client.get('iroas_ury_ext.api.discounts.get_discount_limits', { pos_profile: tenant.posProfile })
    const limits = body?.message || {}
    return Object.fromEntries(DISCOUNT_ROLES.map((role) => [role, Number(limits[role] ?? 100)]))
  } catch (err) {
    if (err instanceof UryError && (err.status === 404 || err.code === 'forbidden' || err.code === 'not_found')) return null
    throw err
  }
}

/** input: { 'URY Cashier': 10, 'URY Captain': 5, 'URY Manager': 25 } */
export async function setUryDiscountLimits(tenant, input = {}) {
  const limits = {}
  for (const role of DISCOUNT_ROLES) {
    const value = Number(input?.[role])
    if (!Number.isFinite(value) || value < 0 || value > 100) throw new PosEditError('invalid_limit', 'Each limit must be between 0 and 100%.')
    limits[role] = Math.round(value * 100) / 100
  }
  try {
    await tenant.client.post('iroas_ury_ext.api.discounts.set_discount_limits', { pos_profile: tenant.posProfile, limits: JSON.stringify(limits) })
  } catch (err) {
    rethrowPosEdit(err, 'Your POS login cannot change discount rules.')
  }
  return getUryPaymentSetup(tenant)
}

export async function getUryPaymentSetup(tenant) {
  const [profile, modes, discounts, limits] = await Promise.all([
    loadProfile(tenant),
    tenant.client.getList('Mode of Payment', { fields: ['name', 'type', 'enabled'], limit: 200 }),
    discountedOrders(tenant),
    discountLimits(tenant),
  ])
  const active = (profile.payments || []).filter((row) => row.mode_of_payment)
  const activeNames = new Set(active.map((row) => row.mode_of_payment))
  const listed = modes
    .filter((mode) => mode.enabled !== 0 && (!HIDDEN_MODES.has(mode.name) || activeNames.has(mode.name)))
    .map((mode) => ({
      name: mode.name,
      type: mode.type || '',
      enabled: activeNames.has(mode.name),
      isDefault: active.some((row) => row.mode_of_payment === mode.name && row.default === 1),
    }))
    .sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name))
  return {
    posProfile: profile.name,
    company: profile.company,
    currency: profile.currency || '',
    discountEnabled: profile.custom_enable_discount === 1,
    discountLimits: limits,
    modes: listed,
    suggested: SUGGESTED_MODES.filter((name) => !listed.some((mode) => mode.name === name)),
    discountedOrders: discounts,
  }
}

/** input: { modes: [name], defaultMode } — new names are created with a company account by URY. */
export async function saveUryPaymentModes(tenant, input = {}) {
  const names = [...new Set((Array.isArray(input.modes) ? input.modes : []).map((name) => cleanText(name, 60)).filter(Boolean))]
  if (!names.length) throw new PosEditError('modes_required', 'Keep at least one payment method on.')
  if (names.some((name) => !MODE_NAME_RE.test(name) || HIDDEN_MODES.has(name))) {
    throw new PosEditError('invalid_mode', 'Use letters, numbers, and spaces for payment method names.')
  }
  const defaultMode = names.includes(input.defaultMode) ? input.defaultMode : names[0]

  try {
    const profile = await loadProfile(tenant)
    await tenant.client.post('ury.ury_pos.api.ensure_payment_mode_accounts', {
      modes: JSON.stringify(names),
      company: profile.company,
    })
    const kept = new Map((profile.payments || []).map((row) => [row.mode_of_payment, row]))
    profile.payments = names.map((name, index) => ({
      ...(kept.get(name) || {}),
      doctype: 'POS Payment Method',
      parent: profile.name,
      parentfield: 'payments',
      parenttype: 'POS Profile',
      mode_of_payment: name,
      default: name === defaultMode ? 1 : 0,
      idx: index + 1,
    }))
    profile.doctype = 'POS Profile'
    await tenant.client.post('frappe.client.save', { doc: profile })
  } catch (err) {
    rethrowPosEdit(err, 'Your POS login cannot change payment methods.')
  }
  return getUryPaymentSetup(tenant)
}

export async function setUryDiscountEnabled(tenant, enabled) {
  if (typeof enabled !== 'boolean') throw new PosEditError('invalid_value', 'Choose on or off.')
  try {
    await tenant.client.post('frappe.client.set_value', {
      doctype: 'POS Profile',
      name: tenant.posProfile,
      fieldname: 'custom_enable_discount',
      value: enabled ? 1 : 0,
    })
  } catch (err) {
    rethrowPosEdit(err, 'Your POS login cannot change discounts.')
  }
  return getUryPaymentSetup(tenant)
}

export async function isUryDiscountEnabled(tenant) {
  const profile = await loadProfile(tenant)
  return profile.custom_enable_discount === 1
}
