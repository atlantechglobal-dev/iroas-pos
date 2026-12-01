// Item barcodes (ERPNext Item Barcode) through iroas_ury_ext.api.barcodes, plus an
// Open Food Facts name suggestion for unknown retail barcodes.

import { UryError } from './uryClient.js'
import { PosEditError, cleanText, rethrowPosEdit } from './posEditError.js'

const METHOD = 'iroas_ury_ext.api.barcodes'

export async function listUryBarcodes(tenant) {
  try {
    return (await tenant.client.get(`${METHOD}.list_barcodes`))?.message || {}
  } catch (err) {
    if (err instanceof UryError && (err.status === 404 || err.code === 'forbidden' || err.code === 'not_found')) return {}
    throw err
  }
}

function code(value) {
  const text = cleanText(value, 40).replace(/\s+/g, '')
  if (!/^[0-9A-Za-z.-]{4,40}$/.test(text)) throw new PosEditError('invalid_barcode', 'That barcode is not valid.')
  return text
}

async function suggestProduct(barcode) {
  if (!/^\d{8,14}$/.test(barcode)) return null
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 4000)
  try {
    const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${barcode}.json?fields=product_name,brands,quantity`, {
      headers: { 'User-Agent': 'IROAS-POS/1.0' },
      signal: controller.signal,
    })
    if (!res.ok) return null
    const body = await res.json()
    const p = body?.status === 1 ? body.product : null
    if (!p?.product_name) return null
    const quantity = p.quantity && !p.product_name.toLowerCase().includes(String(p.quantity).toLowerCase()) ? p.quantity : ''
    const name = [p.product_name, quantity].filter(Boolean).join(' ')
    return { name: name.slice(0, 140), source: 'Open Food Facts' }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export async function lookupUryBarcode(tenant, value) {
  const barcode = code(value)
  let result
  try {
    result = (await tenant.client.get(`${METHOD}.lookup`, { barcode }))?.message
  } catch (err) {
    rethrowPosEdit(err, 'Your POS login cannot read items.')
  }
  if (!result?.found) return { ...result, barcode, found: false, suggestion: await suggestProduct(barcode) }
  return result
}

async function write(tenant, method, body) {
  try {
    return (await tenant.client.post(`${METHOD}.${method}`, body))?.message || []
  } catch (err) {
    rethrowPosEdit(err, 'Your POS login cannot change item barcodes.')
  }
}

export function assignUryBarcode(tenant, itemCode, barcode) {
  return write(tenant, 'assign', { item_code: cleanText(itemCode), barcode: code(barcode) })
}

export function removeUryBarcode(tenant, itemCode, barcode) {
  return write(tenant, 'remove', { item_code: cleanText(itemCode), barcode: code(barcode) })
}

export function generateUryBarcode(tenant, itemCode) {
  return write(tenant, 'generate', { item_code: cleanText(itemCode) })
}
