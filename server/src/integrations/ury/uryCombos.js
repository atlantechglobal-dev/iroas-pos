// Combos are ERPNext Product Bundles on the branch menu, managed through iroas_ury_ext.api.combos.

import { clearUryMenuCache } from './uryMenu.js'
import { PosEditError, cleanText, rethrowPosEdit } from './posEditError.js'

const MAX_PRICE = 1_000_000

async function call(tenant, method, body, { write = false } = {}) {
  try {
    const res = write
      ? await tenant.client.post(`iroas_ury_ext.api.combos.${method}`, body)
      : await tenant.client.get(`iroas_ury_ext.api.combos.${method}`, body)
    if (write) clearUryMenuCache()
    return res?.message || { combos: [] }
  } catch (err) {
    rethrowPosEdit(err, 'Your POS login cannot change combos.')
  }
}

export function listUryCombos(tenant) {
  return call(tenant, 'list_combos', {})
}

function comboInput(input = {}) {
  const name = cleanText(input.name)
  const rate = Number(input.rate)
  if (!name) throw new PosEditError('name_required', 'Enter a combo name.')
  if (!Number.isFinite(rate) || rate <= 0 || rate > MAX_PRICE) throw new PosEditError('invalid_price', 'Enter a combo price greater than 0.')
  const components = (Array.isArray(input.components) ? input.components : [])
    .map((line) => ({ item: cleanText(line?.item), qty: Number(line?.qty) }))
    .filter((line) => line.item)
  if (components.some((line) => !Number.isFinite(line.qty) || line.qty <= 0 || line.qty > 100)) {
    throw new PosEditError('invalid_qty', 'Enter a quantity between 1 and 100 for each item.')
  }
  if (components.reduce((sum, line) => sum + line.qty, 0) < 2) throw new PosEditError('items_required', 'A combo needs at least two items.')
  return {
    name,
    rate: Math.round(rate * 100) / 100,
    course: cleanText(input.course),
    components: JSON.stringify(components),
  }
}

export function createUryCombo(tenant, input) {
  return call(tenant, 'save_combo', comboInput(input), { write: true })
}

export function updateUryCombo(tenant, code, input) {
  return call(tenant, 'save_combo', { ...comboInput(input), item_code: cleanText(code) }, { write: true })
}

export function setUryComboAvailable(tenant, code, available) {
  if (typeof available !== 'boolean') throw new PosEditError('invalid_available', 'Availability must be true or false.')
  return call(tenant, 'set_combo_available', { item_code: cleanText(code), available: available ? 1 : 0 }, { write: true })
}

export function deleteUryCombo(tenant, code) {
  return call(tenant, 'delete_combo', { item_code: cleanText(code) }, { write: true })
}
