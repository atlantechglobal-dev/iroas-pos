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

const OPEN_FACTS = [
  ['https://world.openfoodfacts.org', 'Open Food Facts'],
  ['https://world.openproductsfacts.org', 'Open Products Facts'],
  ['https://world.openbeautyfacts.org', 'Open Beauty Facts'],
]
const suggestions = new Map()

async function getJson(url) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 4000)
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'IROAS-POS/1.0' }, signal: controller.signal })
    return res.ok ? await res.json() : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

const tidy = (v) => String(v || '').replace(/\s+/g, ' ').trim()

/** "6 x 330 ml" is a pack; anything else scanned is counted one piece at a time. */
export function uomFor(quantity) {
  return /\d\s*[x×]\s*\d/i.test(String(quantity || '')) ? 'Pack' : 'Nos'
}

export function productName({ name, brand, quantity }) {
  let text = tidy(name)
  const b = tidy(String(brand || '').split(',')[0])
  if (b && b.length <= 24 && !/\b(SA|NV|LTD|PTY|INC|LLC)\b/i.test(b) && !text.toLowerCase().includes(b.toLowerCase())) text = `${b} ${text}`
  const q = tidy(quantity)
  if (q && !text.toLowerCase().replace(/\s/g, '').includes(q.toLowerCase().replace(/\s/g, ''))) text = `${text} ${q}`
  return text.slice(0, 140)
}

async function fromOpenFacts(base, source, barcode) {
  const body = await getJson(`${base}/api/v2/product/${barcode}.json?fields=product_name,product_name_en,brands,quantity`)
  const p = body?.status === 1 ? body.product : null
  const name = tidy(p?.product_name_en || p?.product_name)
  if (!name) return null
  return { name: productName({ name, brand: p.brands, quantity: p.quantity }), uom: uomFor(p.quantity), source }
}

async function fromUpcItemDb(barcode) {
  const body = await getJson(`https://api.upcitemdb.com/prod/trial/lookup?upc=${barcode}`)
  const name = tidy(body?.items?.[0]?.title)
  if (!name) return null
  return { name: productName({ name, brand: body.items[0].brand }), uom: /\b\d+\s*(x|pack|pk)\b/i.test(name) ? 'Pack' : 'Nos', source: 'UPCitemdb' }
}

/** Looks the barcode up in free public product databases, best source first. */
async function suggestProduct(barcode) {
  if (!/^\d{8,14}$/.test(barcode) || /^2\d{12}$/.test(barcode)) return null
  if (suggestions.has(barcode)) return suggestions.get(barcode)
  const lookups = [...OPEN_FACTS.map(([base, source]) => fromOpenFacts(base, source, barcode)), fromUpcItemDb(barcode)]
  let found = null
  for (const lookup of lookups) {
    found = await lookup
    if (found) break
  }
  if (suggestions.size > 2000) suggestions.clear()
  suggestions.set(barcode, found)
  return found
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
