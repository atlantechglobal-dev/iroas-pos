// Stock for the mapped branch's company: Bin quantities per warehouse, recent
// Stock Ledger Entries, and Stock Entry receipts, transfers, and issues.

import { UryError } from './uryClient.js'
import { PosEditError, cleanText, rethrowPosEdit, roundQty } from './posEditError.js'
import { assignUryBarcode, listUryBarcodes, lookupUryBarcode } from './uryBarcodes.js'

const LOW_STOCK = 5
const MAX_QTY = 1_000_000
const UOM_CHOICES = ['Nos', 'Unit', 'Kg', 'Gram', 'Litre', 'Box', 'Pack', 'Plate']
const ENTRY_TYPES = { receive: 'Material Receipt', transfer: 'Material Transfer', issue: 'Material Issue' }

async function posContext(tenant) {
  const profile = (await tenant.client.getDoc('POS Profile', tenant.posProfile)).docs[0]
  const company = profile.company
  const warehouses = await tenant.client.getList('Warehouse', {
    fields: ['name', 'warehouse_name', 'is_group', 'disabled'],
    filters: { company, is_group: 0 },
    limit: 100,
  })
  const own = tenant.warehouses?.length ? new Set(tenant.warehouses) : null
  const others = new Set(tenant.excludeWarehouses || [])
  const usable = warehouses.filter(
    (w) => w.disabled !== 1 && !/transit|work in progress/i.test(w.name) && (own ? own.has(w.name) : !others.has(w.name)),
  )
  usable.sort((a, b) => (a.name === profile.warehouse ? -1 : b.name === profile.warehouse ? 1 : a.name.localeCompare(b.name)))
  return { company, posWarehouse: profile.warehouse || '', currency: profile.currency || '', warehouses: usable.map((w) => w.name) }
}

async function optionalList(client, doctype, opts) {
  try {
    return await client.getList(doctype, opts)
  } catch (err) {
    if (err instanceof UryError && (err.code === 'forbidden' || err.code === 'not_found')) return []
    throw err
  }
}

export async function getUryInventory(tenant) {
  const ctx = await posContext(tenant)
  const { client } = tenant
  const [items, bins, ledger, uoms, groups, barcodes] = await Promise.all([
    client.getList('Item', {
      fields: ['name', 'item_name', 'item_group', 'stock_uom', 'valuation_rate'],
      filters: { is_stock_item: 1, disabled: 0 },
      orderBy: 'item_name asc',
      limit: 2000,
    }),
    ctx.warehouses.length
      ? client.getList('Bin', {
          fields: ['item_code', 'warehouse', 'actual_qty', 'reserved_qty', 'valuation_rate'],
          filters: [['warehouse', 'in', ctx.warehouses]],
          limit: 10000,
        })
      : [],
    ctx.warehouses.length
      ? optionalList(client, 'Stock Ledger Entry', {
          fields: ['name', 'posting_date', 'posting_time', 'item_code', 'warehouse', 'actual_qty', 'qty_after_transaction', 'voucher_type', 'voucher_no'],
          filters: [['warehouse', 'in', ctx.warehouses], ['is_cancelled', '=', 0]],
          orderBy: 'creation desc',
          limit: 25,
        })
      : [],
    optionalList(client, 'UOM', { fields: ['name'], filters: [['name', 'in', UOM_CHOICES]], limit: 20 }),
    optionalList(client, 'Item Group', { fields: ['name'], filters: { is_group: 0 }, limit: 100 }),
    listUryBarcodes(tenant),
  ])

  const qtyByItem = new Map()
  const valueByItem = new Map()
  for (const bin of bins) {
    const byWarehouse = qtyByItem.get(bin.item_code) || {}
    const actual = Number(bin.actual_qty) || 0
    byWarehouse[bin.warehouse] = roundQty(actual)
    qtyByItem.set(bin.item_code, byWarehouse)
    if (actual > 0) valueByItem.set(bin.item_code, (valueByItem.get(bin.item_code) || 0) + actual * (Number(bin.valuation_rate) || 0))
  }
  const names = new Map(items.map((item) => [item.name, item.item_name || item.name]))
  const rows = items.map((item) => {
    const stock = qtyByItem.get(item.name) || {}
    const total = roundQty(Object.values(stock).reduce((sum, qty) => sum + qty, 0))
    const atPos = stock[ctx.posWarehouse] || 0
    const value = valueByItem.get(item.name) || 0
    return {
      code: item.name,
      name: item.item_name || item.name,
      group: item.item_group || '',
      uom: item.stock_uom || '',
      valuationRate: total > 0 && value > 0 ? Math.round((value / total) * 100) / 100 : Number(item.valuation_rate) || 0,
      stock,
      total,
      atPos,
      barcodes: (barcodes[item.name] || []).map((b) => b.barcode),
      status: total <= 0 ? 'out' : atPos <= LOW_STOCK ? 'low' : 'ok',
    }
  })

  return {
    company: ctx.company,
    currency: ctx.currency,
    posWarehouse: ctx.posWarehouse,
    warehouses: ctx.warehouses,
    lowStockAt: LOW_STOCK,
    items: rows,
    movements: ledger.map((row) => ({
      id: row.name,
      at: `${row.posting_date || ''} ${String(row.posting_time || '').slice(0, 5)}`.trim(),
      item: row.item_code,
      itemName: names.get(row.item_code) || row.item_code,
      warehouse: row.warehouse,
      qty: roundQty(Number(row.actual_qty) || 0),
      balance: roundQty(Number(row.qty_after_transaction) || 0),
      voucherType: row.voucher_type,
      voucher: row.voucher_no,
    })),
    uoms: UOM_CHOICES.filter((name) => uoms.some((row) => row.name === name)),
    groups: groups.map((row) => row.name).filter((name) => name !== 'COMBOS').sort(),
  }
}

function amount(value, label) {
  const qty = Number(value)
  if (!Number.isFinite(qty) || qty <= 0 || qty > MAX_QTY) {
    throw new PosEditError('invalid_qty', `Enter a ${label} greater than 0.`)
  }
  return roundQty(qty)
}

async function postStockEntry(tenant, ctx, { type, item, qty, from, to, rate, note, lines }) {
  const rows = (lines || [{ item, qty, rate }]).map((entry) => {
    const line = { item_code: entry.item, qty: entry.qty }
    if (from) line.s_warehouse = from
    if (to) line.t_warehouse = to
    if (type === 'receive') {
      if (entry.rate > 0) line.basic_rate = entry.rate
      else line.allow_zero_valuation_rate = 1
    }
    return line
  })
  try {
    const inserted = await tenant.client.post('frappe.client.insert', {
      doc: {
        doctype: 'Stock Entry',
        stock_entry_type: ENTRY_TYPES[type],
        purpose: ENTRY_TYPES[type],
        company: ctx.company,
        remarks: note ? `IROAS: ${note}` : 'IROAS owner panel',
        items: rows,
      },
    })
    const doc = inserted?.message
    if (!doc?.name) throw new PosEditError('rejected', 'The POS did not save the stock entry.', { status: 502 })
    await tenant.client.post('frappe.client.submit', { doc })
    return doc.name
  } catch (err) {
    rethrowPosEdit(err, 'Your POS login cannot change stock.')
  }
}

/** input: { type: receive|transfer|issue|count, item, qty, from, to, warehouse, rate, note } */
export async function moveUryStock(tenant, input = {}) {
  const ctx = await posContext(tenant)
  const type = String(input.type || '')
  const item = cleanText(input.item)
  const note = cleanText(input.note, 200)
  if (!item) throw new PosEditError('item_required', 'Choose an item.')
  const known = await tenant.client.getList('Item', {
    fields: ['name', 'is_stock_item', 'disabled'],
    filters: { name: item },
    limit: 1,
  })
  if (!known[0] || known[0].is_stock_item !== 1 || known[0].disabled === 1) {
    throw new PosEditError('item_not_found', 'This item does not keep stock.', { status: 404 })
  }
  const checkWarehouse = (name, label) => {
    const value = cleanText(name)
    if (!ctx.warehouses.includes(value)) throw new PosEditError('invalid_warehouse', `Choose a ${label} warehouse.`)
    return value
  }

  let entry
  if (type === 'count') {
    const warehouse = checkWarehouse(input.warehouse, 'stock')
    const counted = Number(input.qty)
    if (!Number.isFinite(counted) || counted < 0 || counted > MAX_QTY) throw new PosEditError('invalid_qty', 'Enter the counted quantity.')
    const bins = await tenant.client.getList('Bin', {
      fields: ['actual_qty'],
      filters: { item_code: item, warehouse },
      limit: 1,
    })
    const current = roundQty(Number(bins[0]?.actual_qty) || 0)
    const diff = roundQty(counted - current)
    if (diff === 0) return { entry: null, unchanged: true, inventory: await getUryInventory(tenant) }
    entry = await postStockEntry(tenant, ctx, {
      type: diff > 0 ? 'receive' : 'issue',
      item,
      qty: Math.abs(diff),
      ...(diff > 0 ? { to: warehouse } : { from: warehouse }),
      note: note || `Stock count ${current} → ${roundQty(counted)}`,
    })
  } else if (type === 'receive') {
    const rate = Number(input.rate) || 0
    if (rate < 0 || rate > MAX_QTY) throw new PosEditError('invalid_rate', 'Enter a valid cost.')
    entry = await postStockEntry(tenant, ctx, { type, item, qty: amount(input.qty, 'quantity'), to: checkWarehouse(input.to, 'receiving'), rate, note })
  } else if (type === 'transfer') {
    const from = checkWarehouse(input.from, 'source')
    const to = checkWarehouse(input.to, 'target')
    if (from === to) throw new PosEditError('same_warehouse', 'Choose two different warehouses.')
    entry = await postStockEntry(tenant, ctx, { type, item, qty: amount(input.qty, 'quantity'), from, to, note })
  } else if (type === 'issue') {
    entry = await postStockEntry(tenant, ctx, { type, item, qty: amount(input.qty, 'quantity'), from: checkWarehouse(input.from, 'stock'), note })
  } else {
    throw new PosEditError('invalid_type', 'Choose what to do with the stock.')
  }
  return { entry, inventory: await getUryInventory(tenant) }
}

/** Scan-to-stock: one Material Receipt for all scanned lines. input: { warehouse, lines: [{ item, qty }], note } */
export async function receiveScannedStock(tenant, input = {}) {
  const ctx = await posContext(tenant)
  const warehouse = cleanText(input.warehouse)
  if (!ctx.warehouses.includes(warehouse)) throw new PosEditError('invalid_warehouse', 'Choose the warehouse to receive into.')
  const lines = Array.isArray(input.lines) ? input.lines.slice(0, 200) : []
  for (const line of lines) {
    if (!cleanText(line?.item) && !cleanText(line?.name)) throw new PosEditError('name_required', 'Enter a name for every new item.')
    amount(line?.qty, 'quantity')
  }
  const merged = new Map()
  for (const line of lines) {
    let item = cleanText(line?.item)
    const barcode = cleanText(line?.barcode, 40)
    if (!item) {
      const existing = barcode ? await lookupUryBarcode(tenant, barcode) : null
      item = existing?.found ? existing.item : await insertStockItem(tenant, { name: line.name, uom: line.uom, group: input.group, barcode })
    } else if (barcode) {
      await assignUryBarcode(tenant, item, barcode)
    }
    merged.set(item, roundQty((merged.get(item) || 0) + amount(line?.qty, 'quantity')))
  }
  if (!merged.size) throw new PosEditError('lines_required', 'Scan at least one item.')
  const codes = [...merged.keys()]
  const known = await tenant.client.getList('Item', {
    fields: ['name', 'is_stock_item', 'disabled'],
    filters: [['name', 'in', codes]],
    limit: codes.length,
  })
  const bad = codes.filter((code) => !known.some((row) => row.name === code && row.is_stock_item === 1 && row.disabled !== 1))
  if (bad.length) throw new PosEditError('item_not_found', `These items do not keep stock: ${bad.join(', ')}.`, { status: 404 })
  const entry = await postStockEntry(tenant, ctx, {
    type: 'receive',
    to: warehouse,
    lines: codes.map((item) => ({ item, qty: merged.get(item) })),
    note: cleanText(input.note, 200) || 'Scanned stock',
  })
  return { entry, received: codes.length, inventory: await getUryInventory(tenant) }
}

function itemCode(name) {
  return name.normalize('NFKD').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 20) || 'STOCK'
}

/** A stock-only item (an ingredient or packaging), with optional opening stock. */
export async function createUryStockItem(tenant, input = {}) {
  const ctx = await posContext(tenant)
  const opening = input.openingQty === '' || input.openingQty == null ? 0 : Number(input.openingQty)
  if (!Number.isFinite(opening) || opening < 0 || opening > MAX_QTY) throw new PosEditError('invalid_qty', 'Enter a valid opening quantity.')
  const code = await insertStockItem(tenant, { ...input, group: cleanText(input.group) || 'Raw Material' })
  if (opening > 0) {
    const to = ctx.warehouses.includes(input.warehouse) ? input.warehouse : ctx.warehouses.find((w) => /stores/i.test(w)) || ctx.posWarehouse
    await postStockEntry(tenant, ctx, { type: 'receive', item: code, qty: roundQty(opening), to, rate: Number(input.rate) || 0, note: 'Opening stock' })
  }
  return { code, inventory: await getUryInventory(tenant) }
}

async function insertStockItem(tenant, input) {
  const name = cleanText(input.name)
  const uom = cleanText(input.uom) || 'Nos'
  const group = cleanText(input.group) || 'Products'
  if (!name) throw new PosEditError('name_required', 'Enter an item name.')
  if (!UOM_CHOICES.includes(uom)) throw new PosEditError('invalid_uom', 'Choose a unit.')

  let code = itemCode(name)
  for (let n = 0; n < 50; n += 1) {
    const candidate = n === 0 ? code : `${code.slice(0, 16)}${n + 1}`
    const found = await tenant.client.getList('Item', { fields: ['name'], filters: { name: candidate }, limit: 1 })
    if (!found.length) {
      code = candidate
      break
    }
    if (n === 49) throw new PosEditError('item_exists', 'Choose a different item name.')
  }
  const groups = await optionalList(tenant.client, 'Item Group', { fields: ['name'], filters: { name: group }, limit: 1 })
  try {
    await tenant.client.post('frappe.client.insert', {
      doc: {
        doctype: 'Item',
        item_code: code,
        item_name: name,
        item_group: groups.length ? group : 'Products',
        stock_uom: uom,
        is_stock_item: 1,
        is_sales_item: 0,
        include_item_in_manufacturing: 1,
      },
    })
  } catch (err) {
    rethrowPosEdit(err, 'Your POS login cannot add items.')
  }
  if (cleanText(input.barcode)) await assignUryBarcode(tenant, code, input.barcode)
  return code
}
