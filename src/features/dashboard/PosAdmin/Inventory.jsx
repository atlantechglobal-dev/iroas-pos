import { useMemo, useState } from 'react'
import { DashboardLayout } from '@/shared/ui/layout/DashboardLayout'
import { useToast } from '@/shared/ui/feedback/ToastProvider'
import { usePosResource } from '@/shared/hooks/usePosResource'
import { api } from '@/shared/lib/api'
import { Modal, PosResourceNote, money, qty } from '@/features/dashboard/PosAdmin/posAdminShared'
import { ItemBarcodeModal, ScanStockModal, printLabels } from '@/features/dashboard/PosAdmin/Barcodes'
import '@/features/dashboard/PosAdmin/PosAdmin.css'

const MOVE_TYPES = [
  { key: 'receive', label: 'Receive' },
  { key: 'transfer', label: 'Transfer' },
  { key: 'issue', label: 'Use / waste' },
  { key: 'count', label: 'Stock count' },
]

const VOUCHER_LABELS = {
  'Stock Entry': 'Stock entry',
  'Stock Reconciliation': 'Stock count',
  'Sales Invoice': 'Sale',
  'POS Invoice': 'Sale',
  'Purchase Receipt': 'Purchase',
}

function shortWarehouse(name) {
  return String(name || '').replace(/\s+-\s+[A-Z0-9]{1,6}$/, '')
}

function MoveStockModal({ inventory, item, initialType, onClose, onDone }) {
  const toast = useToast()
  const stores = inventory.warehouses.find((w) => /stores/i.test(w)) || inventory.warehouses[0] || ''
  const [type, setType] = useState(initialType)
  const [form, setForm] = useState({
    qty: '',
    rate: '',
    note: '',
    to: type === 'receive' ? stores : inventory.posWarehouse,
    from: stores,
    warehouse: inventory.posWarehouse,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (patch) => setForm((current) => ({ ...current, ...patch }))

  const switchType = (next) => {
    setType(next)
    setError('')
    if (next === 'receive') set({ to: stores })
    if (next === 'transfer') set({ from: stores, to: inventory.posWarehouse })
    if (next === 'issue') set({ from: inventory.posWarehouse })
  }

  const current = (warehouse) => item.stock?.[warehouse] || 0

  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      const payload = { type, item: item.code, qty: Number(form.qty), note: form.note }
      if (type === 'receive') Object.assign(payload, { to: form.to, rate: Number(form.rate) || 0 })
      if (type === 'transfer') Object.assign(payload, { from: form.from, to: form.to })
      if (type === 'issue') Object.assign(payload, { from: form.from })
      if (type === 'count') Object.assign(payload, { warehouse: form.warehouse })
      const res = await api.movePosStock(payload)
      toast.success(res?.data?.unchanged ? 'Count matches, nothing changed.' : `Stock updated for ${item.name}.`)
      onDone(res?.data?.inventory)
    } catch (err) {
      setError(err?.message || 'Could not update stock.')
      setBusy(false)
    }
  }

  const warehouseSelect = (field, label) => (
    <label>
      {label}
      <select value={form[field]} onChange={(event) => set({ [field]: event.target.value })}>
        {inventory.warehouses.map((w) => (
          <option key={w} value={w}>
            {shortWarehouse(w)} ({qty(current(w))} {item.uom})
          </option>
        ))}
      </select>
    </label>
  )

  return (
    <Modal
      title={item.name}
      subtitle={`${item.code} · ${qty(item.total)} ${item.uom} in stock`}
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <footer>
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="is-primary" disabled={busy || form.qty === ''}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </footer>
      }
    >
      <div className="pa-type-tabs" role="tablist">
        {MOVE_TYPES.map((option) => (
          <button
            key={option.key}
            type="button"
            role="tab"
            aria-selected={type === option.key}
            className={type === option.key ? 'is-active' : ''}
            onClick={() => switchType(option.key)}
          >
            {option.label}
          </button>
        ))}
      </div>

      {type === 'receive' ? (
        <>
          {warehouseSelect('to', 'Receive into')}
          <div className="pa-grid-2">
            <label>
              Quantity ({item.uom})
              <input type="number" min="0" step="any" autoFocus value={form.qty} onChange={(e) => set({ qty: e.target.value })} />
            </label>
            <label>
              Cost per {item.uom} (optional)
              <input type="number" min="0" step="0.01" value={form.rate} onChange={(e) => set({ rate: e.target.value })} />
            </label>
          </div>
        </>
      ) : null}
      {type === 'transfer' ? (
        <>
          <div className="pa-grid-2">
            {warehouseSelect('from', 'From')}
            {warehouseSelect('to', 'To')}
          </div>
          <label>
            Quantity ({item.uom})
            <input type="number" min="0" step="any" autoFocus value={form.qty} onChange={(e) => set({ qty: e.target.value })} />
          </label>
          <p className="pa-hint">The POS sells from {shortWarehouse(inventory.posWarehouse)}. Move stock there from the store room.</p>
        </>
      ) : null}
      {type === 'issue' ? (
        <>
          {warehouseSelect('from', 'Take from')}
          <label>
            Quantity used or wasted ({item.uom})
            <input type="number" min="0" step="any" autoFocus value={form.qty} onChange={(e) => set({ qty: e.target.value })} />
          </label>
        </>
      ) : null}
      {type === 'count' ? (
        <>
          {warehouseSelect('warehouse', 'Warehouse counted')}
          <label>
            Counted quantity ({item.uom})
            <input type="number" min="0" step="any" autoFocus value={form.qty} onChange={(e) => set({ qty: e.target.value })} />
          </label>
          <p className="pa-hint">
            The system has {qty(current(form.warehouse))} {item.uom}. Saving adds or removes the difference.
          </p>
        </>
      ) : null}
      <label>
        Note (optional)
        <input maxLength={200} value={form.note} onChange={(e) => set({ note: e.target.value })} placeholder="e.g. Supplier delivery, spillage" />
      </label>
      {error ? <p className="pa-error">{error}</p> : null}
    </Modal>
  )
}

function AddStockItemModal({ inventory, onClose, onDone }) {
  const toast = useToast()
  const stores = inventory.warehouses.find((w) => /stores/i.test(w)) || inventory.posWarehouse
  const [form, setForm] = useState({
    name: '',
    uom: inventory.uoms.includes('Kg') ? 'Kg' : inventory.uoms[0] || 'Nos',
    group: inventory.groups.includes('Raw Material') ? 'Raw Material' : inventory.groups[0] || '',
    openingQty: '',
    rate: '',
    warehouse: stores,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (patch) => setForm((current) => ({ ...current, ...patch }))

  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await api.createPosStockItem(form)
      toast.success(`${form.name.trim()} added to inventory.`)
      onDone(res?.data?.inventory)
    } catch (err) {
      setError(err?.message || 'Could not add the item.')
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Add stock item"
      subtitle="For ingredients and packaging you track but do not sell on the menu."
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <footer>
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="is-primary" disabled={busy || !form.name.trim()}>
            {busy ? 'Adding…' : 'Add item'}
          </button>
        </footer>
      }
    >
      <label>
        Item name
        <input autoFocus maxLength={140} value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Mozzarella" />
      </label>
      <div className="pa-grid-2">
        <label>
          Unit
          <select value={form.uom} onChange={(e) => set({ uom: e.target.value })}>
            {inventory.uoms.map((uom) => (
              <option key={uom}>{uom}</option>
            ))}
          </select>
        </label>
        <label>
          Group
          <select value={form.group} onChange={(e) => set({ group: e.target.value })}>
            {inventory.groups.map((group) => (
              <option key={group}>{group}</option>
            ))}
          </select>
        </label>
        <label>
          Opening stock (optional)
          <input type="number" min="0" step="any" value={form.openingQty} onChange={(e) => set({ openingQty: e.target.value })} />
        </label>
        <label>
          Cost per unit (optional)
          <input type="number" min="0" step="0.01" value={form.rate} onChange={(e) => set({ rate: e.target.value })} />
        </label>
      </div>
      <label>
        Keep opening stock in
        <select value={form.warehouse} onChange={(e) => set({ warehouse: e.target.value })}>
          {inventory.warehouses.map((w) => (
            <option key={w} value={w}>
              {shortWarehouse(w)}
            </option>
          ))}
        </select>
      </label>
      {error ? <p className="pa-error">{error}</p> : null}
    </Modal>
  )
}

function Inventory() {
  const inventory = usePosResource(api.getPosInventory)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [groupFilter, setGroupFilter] = useState('')
  const [moving, setMoving] = useState(null)
  const [adding, setAdding] = useState(false)
  const [barcodeItem, setBarcodeItem] = useState(null)
  const [scanning, setScanning] = useState(false)
  const pageToast = useToast()
  const data = inventory.data

  const items = useMemo(() => {
    const term = search.trim().toLowerCase()
    return (data?.items || []).filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false
      if (groupFilter && item.group !== groupFilter) return false
      return !term || item.name.toLowerCase().includes(term) || item.code.toLowerCase().includes(term)
    })
  }, [data, search, statusFilter, groupFilter])

  const totals = useMemo(() => {
    const all = data?.items || []
    return {
      count: all.length,
      low: all.filter((item) => item.status === 'low').length,
      out: all.filter((item) => item.status === 'out').length,
      value: all.reduce((sum, item) => sum + Math.max(item.total, 0) * (item.valuationRate || 0), 0),
    }
  }, [data])

  const groups = useMemo(() => [...new Set((data?.items || []).map((item) => item.group).filter(Boolean))].sort(), [data])

  const applyUpdate = (next) => {
    if (next) inventory.replaceData(next)
    else inventory.reload()
    setMoving(null)
    setAdding(false)
    setScanning(false)
  }

  const updateBarcodes = (code, barcodes) =>
    inventory.replaceData((current) => ({ ...current, items: current.items.map((i) => (i.code === code ? { ...i, barcodes } : i)) }))

  const printAll = () => {
    const labels = items.filter((i) => i.barcodes?.length).map((i) => ({ name: i.name, barcode: i.barcodes[0] }))
    if (!labels.length) {
      pageToast.info('No item in this list has a barcode yet. Click "+ Add" in the Barcode column to add one.')
      return
    }
    if (!printLabels(labels)) pageToast.info('Allow pop-ups to print labels.')
  }

  return (
    <DashboardLayout pageClassName="pos-admin-page" activeNav="inventory">
      <div className="pa-head">
        <div>
          <p className="pa-kicker">POS management</p>
          <h1>Inventory</h1>
          <p className="pa-desc">
            Live stock from your POS. Receive deliveries, move stock to the kitchen, record waste, and do stock counts here.
            Every change shows up in URY POS straight away.
          </p>
        </div>
        {data ? (
          <div className="pa-actions">
            <button type="button" className="pa-btn" onClick={inventory.reload}>
              Refresh
            </button>
            <button type="button" className="pa-btn" onClick={printAll}>
              Print labels
            </button>
            <button type="button" className="pa-btn" onClick={() => setAdding(true)}>
              Add stock item
            </button>
            <button type="button" className="pa-btn is-primary" onClick={() => setScanning(true)}>
              Scan stock in
            </button>
          </div>
        ) : null}
      </div>

      <PosResourceNote resource={inventory} what="inventory" />

      {data ? (
        <>
          <div className="pa-tiles">
            <div className="pa-tile">
              <small>Stock items</small>
              <strong>{totals.count}</strong>
            </div>
            <div className={`pa-tile${totals.low ? ' is-warn' : ''}`}>
              <small>Low at POS (≤ {data.lowStockAt})</small>
              <strong>{totals.low}</strong>
            </div>
            <div className={`pa-tile${totals.out ? ' is-bad' : ''}`}>
              <small>Out of stock</small>
              <strong>{totals.out}</strong>
            </div>
            <div className="pa-tile">
              <small>Stock value</small>
              <strong>{money(totals.value, data.currency)}</strong>
            </div>
          </div>

          <section className="pa-card">
            <div className="pa-toolbar">
              <input type="search" placeholder="Search items" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search items" />
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Stock status">
                <option value="all">All stock</option>
                <option value="low">Low stock</option>
                <option value="out">Out of stock</option>
                <option value="ok">In stock</option>
              </select>
              <select value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)} aria-label="Item group">
                <option value="">All groups</option>
                {groups.map((group) => (
                  <option key={group}>{group}</option>
                ))}
              </select>
            </div>
            <div className="pa-table-wrap">
              <table className="pa-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Group</th>
                    <th>Barcode</th>
                    {data.warehouses.map((w) => (
                      <th key={w} className="num">
                        {shortWarehouse(w)}
                        {w === data.posWarehouse ? ' (POS)' : ''}
                      </th>
                    ))}
                    <th className="num">Total</th>
                    <th>Status</th>
                    <th className="num">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.code}>
                      <td>
                        <strong>{item.name}</strong>
                        <small>{item.code}</small>
                      </td>
                      <td>{item.group}</td>
                      <td>
                        <button type="button" className="pa-link-btn pa-barcode-cell" onClick={() => setBarcodeItem(item)}>
                          {item.barcodes?.[0] || '+ Add'}
                          {item.barcodes?.length > 1 ? ` +${item.barcodes.length - 1}` : ''}
                        </button>
                      </td>
                      {data.warehouses.map((w) => (
                        <td key={w} className="num">
                          {qty(item.stock[w] || 0)}
                        </td>
                      ))}
                      <td className="num">
                        <strong>{qty(item.total)}</strong> {item.uom}
                      </td>
                      <td>
                        <span className={`pa-pill${item.status === 'out' ? ' is-bad' : item.status === 'low' ? ' is-warn' : ''}`}>
                          {item.status === 'out' ? 'Out' : item.status === 'low' ? 'Low' : 'In stock'}
                        </span>
                      </td>
                      <td>
                        <div className="pa-row-actions">
                          <button type="button" className="pa-btn is-small" onClick={() => setMoving({ item, type: 'receive' })}>
                            Receive
                          </button>
                          <button type="button" className="pa-btn is-small" onClick={() => setMoving({ item, type: 'transfer' })}>
                            Move
                          </button>
                          <button type="button" className="pa-btn is-small" onClick={() => setMoving({ item, type: 'count' })}>
                            Count
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!items.length ? <p className="pa-empty">No items match.</p> : null}
            </div>
          </section>

          <section className="pa-card">
            <div className="pa-card-head">
              <div>
                <h2>Recent stock movements</h2>
                <p className="pa-sub">Sales, deliveries, transfers, and counts across your warehouses.</p>
              </div>
            </div>
            {data.movements.length ? (
              <div className="pa-table-wrap">
                <table className="pa-table">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Item</th>
                      <th>Warehouse</th>
                      <th>Type</th>
                      <th className="num">Change</th>
                      <th className="num">Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.movements.map((row) => (
                      <tr key={row.id}>
                        <td>{row.at}</td>
                        <td>{row.itemName}</td>
                        <td>{shortWarehouse(row.warehouse)}</td>
                        <td>
                          {VOUCHER_LABELS[row.voucherType] || row.voucherType}
                          <small>{row.voucher}</small>
                        </td>
                        <td className={`num ${row.qty >= 0 ? 'pa-qty-in' : 'pa-qty-out'}`}>
                          {row.qty > 0 ? '+' : ''}
                          {qty(row.qty)}
                        </td>
                        <td className="num">{qty(row.balance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="pa-empty">No stock movements yet.</p>
            )}
          </section>
        </>
      ) : null}

      {moving && data ? (
        <MoveStockModal
          key={`${moving.item.code}-${moving.type}`}
          inventory={data}
          item={moving.item}
          initialType={moving.type}
          onClose={() => setMoving(null)}
          onDone={applyUpdate}
        />
      ) : null}
      {barcodeItem ? <ItemBarcodeModal item={barcodeItem} onClose={() => setBarcodeItem(null)} onChanged={updateBarcodes} /> : null}
      {scanning && data ? <ScanStockModal inventory={data} onClose={() => setScanning(false)} onDone={applyUpdate} /> : null}
      {adding && data ? <AddStockItemModal inventory={data} onClose={() => setAdding(false)} onDone={applyUpdate} /> : null}
    </DashboardLayout>
  )
}

export default Inventory
