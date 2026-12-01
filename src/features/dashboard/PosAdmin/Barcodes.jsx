import { useEffect, useRef, useState } from 'react'
import JsBarcode from 'jsbarcode'
import { api } from '@/shared/lib/api'
import { useToast } from '@/shared/ui/feedback/ToastProvider'
import { Modal, qty } from '@/features/dashboard/PosAdmin/posAdminShared'

function formatFor(code) {
  if (/^\d{13}$/.test(code)) return 'EAN13'
  if (/^\d{12}$/.test(code)) return 'UPC'
  if (/^\d{8}$/.test(code)) return 'EAN8'
  return 'CODE128'
}

function drawBarcode(svg, code, { height = 50, width = 1.6, fontSize = 13 } = {}) {
  try {
    JsBarcode(svg, code, { format: formatFor(code), height, width, fontSize, margin: 6, displayValue: true })
  } catch {
    JsBarcode(svg, code, { format: 'CODE128', height, width, fontSize, margin: 6, displayValue: true })
  }
}

export function BarcodeSvg({ code, height }) {
  const ref = useRef(null)
  useEffect(() => {
    if (ref.current && code) drawBarcode(ref.current, code, { height })
  }, [code, height])
  return <svg ref={ref} role="img" aria-label={`Barcode ${code}`} />
}

function barcodeMarkup(code) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  drawBarcode(svg, code, { height: 42, width: 1.5, fontSize: 12 })
  return svg.outerHTML
}

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** A4 sheet of 3 × 8 labels (63.5 × 33.9 mm), the common sticker sheet size. */
export function printLabels(labels) {
  const popup = window.open('', 'iroas-labels', 'width=900,height=1000')
  if (!popup) return false
  const cells = labels
    .map((label) => `<div class="label"><strong>${escapeHtml(label.name)}</strong>${barcodeMarkup(label.barcode)}</div>`)
    .join('')
  popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Barcode labels</title>
    <style>
      @page { size: A4; margin: 10mm 7mm; }
      body { margin: 0; font-family: Arial, sans-serif; }
      .sheet { display: grid; grid-template-columns: repeat(3, 63.5mm); grid-auto-rows: 33.9mm; column-gap: 2.5mm; }
      .label { box-sizing: border-box; padding: 2mm; display: flex; flex-direction: column; align-items: center; justify-content: center; overflow: hidden; border: 1px dashed #ddd; }
      .label strong { font-size: 9pt; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .label svg { max-width: 100%; height: auto; }
      @media print { .label { border: none; } .hint { display: none; } }
      .hint { padding: 8px 12px; font-size: 13px; background: #f7f6f2; }
    </style></head><body>
    <p class="hint">${labels.length} label(s). Use A4 sticker sheets with 24 labels (3 × 8) and print at 100% scale.</p>
    <div class="sheet">${cells}</div>
    <script>window.addEventListener('load', () => setTimeout(() => window.print(), 300))<\/script>
    </body></html>`)
  popup.document.close()
  return true
}

export function ItemBarcodeModal({ item, onClose, onChanged }) {
  const toast = useToast()
  const [barcodes, setBarcodes] = useState(item.barcodes || [])
  const [input, setInput] = useState('')
  const [copies, setCopies] = useState('6')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const run = async (fn, success) => {
    setBusy(true)
    setError('')
    try {
      const res = await fn()
      const next = (res?.data?.barcodes || []).map((b) => b.barcode)
      setBarcodes(next)
      onChanged(item.code, next)
      if (success) toast.success(success)
      return true
    } catch (err) {
      setError(err?.message || 'Could not save the barcode.')
      return false
    } finally {
      setBusy(false)
    }
  }

  const [camera, setCamera] = useState(false)

  const link = async (scanned) => {
    const code = (typeof scanned === 'string' ? scanned : input).trim()
    if (!code) return
    if (await run(() => api.assignBarcode(item.code, code), 'Barcode linked.')) setInput('')
  }

  const onCameraCode = (code) => {
    setCamera(false)
    setInput(code)
    link(code)
  }

  const print = () => {
    const count = Math.min(Math.max(Number(copies) || 1, 1), 240)
    const ok = printLabels(Array.from({ length: count }, () => ({ name: item.name, barcode: barcodes[0] })))
    if (!ok) toast.info('Allow pop-ups to print labels.')
  }

  return (
    <Modal title={`${item.name} barcodes`} subtitle={item.code} busy={busy} onClose={onClose} onSubmit={link}>
      {barcodes.length ? (
        <div className="pa-barcode-list">
          {barcodes.map((code) => (
            <div key={code} className="pa-barcode">
              <BarcodeSvg code={code} />
              <button type="button" className="pa-link-btn" disabled={busy} onClick={() => run(() => api.removeBarcode(item.code, code), 'Barcode removed.')}>
                Remove
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="pa-note">No barcode yet. Scan the barcode printed on the product, or create an in-store barcode.</p>
      )}

      <label>
        Scan or type a barcode
        <input autoFocus value={input} onChange={(e) => setInput(e.target.value)} placeholder="e.g. 6001234567890" inputMode="numeric" />
      </label>
      <p className="pa-hint" style={{ marginTop: -6 }}>
        Click in the box and scan the product with a USB or Bluetooth barcode scanner, tap “Scan with camera”, or type the number printed under the barcode.
      </p>
      {camera ? <CameraScanner onCode={onCameraCode} onError={(message) => { setError(message); setCamera(false) }} /> : null}
      <div className="pa-actions" style={{ marginBottom: 14 }}>
        <button type="submit" className="pa-btn is-primary" disabled={busy || !input.trim()}>
          Link barcode
        </button>
        <button type="button" className="pa-btn" disabled={busy} onClick={() => { setError(''); setCamera((on) => !on) }}>
          {camera ? 'Stop camera' : 'Scan with camera'}
        </button>
        <button type="button" className="pa-btn" disabled={busy} onClick={() => run(() => api.generateBarcode(item.code), 'In-store barcode created.')}>
          Create in-store barcode
        </button>
      </div>
      <p className="pa-hint">In-store barcodes are EAN-13 codes starting with 20, reserved for use inside your own business.</p>

      {barcodes.length ? (
        <div className="pa-print-row">
          <label>
            Labels to print
            <input type="number" min="1" max="240" value={copies} onChange={(e) => setCopies(e.target.value)} />
          </label>
          <button type="button" className="pa-btn" onClick={print}>
            Print labels
          </button>
        </div>
      ) : null}
      {error ? <p className="pa-error">{error}</p> : null}
    </Modal>
  )
}

function cameraErrorMessage(err) {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return 'The camera only works on the secure (https) site. Open the panel at https://www.iroasdigital.com.'
  if (err?.name === 'NotAllowedError') return 'Camera access is blocked. Tap the lock icon next to the web address, allow Camera, then try again.'
  if (err?.name === 'NotFoundError' || err?.name === 'OverconstrainedError') return 'No camera was found on this device. Use a barcode scanner or type the number.'
  if (err?.name === 'NotReadableError') return 'Another app is using the camera. Close it and try again.'
  return 'Could not open the camera. Use a barcode scanner or type the number.'
}

/** Reports a code once while it stays in view; showing it again after a short gap counts as a new scan. */
export function CameraScanner({ onCode, onError }) {
  const videoRef = useRef(null)
  const handlers = useRef({ onCode, onError })
  handlers.current = { onCode, onError }
  useEffect(() => {
    let controls = null
    let stopped = false
    let last = { text: '', seen: 0 }
    import('@zxing/browser')
      .then(async ({ BrowserMultiFormatReader }) => {
        if (stopped) return
        const reader = new BrowserMultiFormatReader()
        controls = await reader.decodeFromConstraints({ video: { facingMode: { ideal: 'environment' } } }, videoRef.current, (result) => {
          if (!result) return
          const text = result.getText()
          const now = Date.now()
          const fresh = text !== last.text || now - last.seen > 2000
          last = { text, seen: now }
          if (!fresh) return
          navigator.vibrate?.(80)
          handlers.current.onCode(text)
        })
        if (stopped) controls.stop()
      })
      .catch((err) => handlers.current.onError(cameraErrorMessage(err)))
    return () => {
      stopped = true
      controls?.stop()
    }
  }, [])
  return (
    <div className="pa-camera-wrap">
      <video ref={videoRef} className="pa-camera" muted playsInline />
      <p className="pa-hint">Hold the barcode inside the frame, about 15 cm from the camera.</p>
    </div>
  )
}

/** Store keeper flow: scan items (scanner or camera), then receive them into stock in one go. */
export function ScanStockModal({ inventory, onClose, onDone }) {
  const toast = useToast()
  const stores = inventory.warehouses.find((w) => /stores/i.test(w)) || inventory.posWarehouse
  const [warehouse, setWarehouse] = useState(stores)
  const [input, setInput] = useState('')
  const [lines, setLines] = useState([])
  const [unknown, setUnknown] = useState(null)
  const [camera, setCamera] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef(null)
  const lastScan = useRef({ code: '', at: 0 })

  const addLine = (item, name, uom) =>
    setLines((current) => {
      const found = current.find((l) => l.item === item)
      if (found) return current.map((l) => (l.item === item ? { ...l, qty: l.qty + 1 } : l))
      return [{ item, name, uom, qty: 1 }, ...current]
    })

  const handleCode = async (raw) => {
    const code = String(raw || '').trim()
    if (!code) return
    const now = Date.now()
    if (code === lastScan.current.code && now - lastScan.current.at < 1500) return
    lastScan.current = { code, at: now }
    setError('')
    const local = inventory.items.find((i) => i.barcodes?.includes(code) || i.code === code)
    if (local) {
      addLine(local.code, local.name, local.uom)
      return
    }
    try {
      const res = await api.lookupBarcode(code)
      const found = res?.data
      if (found?.found && found.isStockItem && !found.disabled) addLine(found.item, found.itemName, found.uom)
      else if (found?.found) setError(`${found.itemName} does not keep stock.`)
      else setUnknown({ barcode: code, suggestion: found?.suggestion?.name || '', linkTo: '', newName: found?.suggestion?.name || '' })
    } catch (err) {
      setError(err?.message || 'Could not look up this barcode.')
    }
  }

  const submitInput = () => {
    const code = input
    setInput('')
    handleCode(code)
    inputRef.current?.focus()
  }

  const resolveUnknown = async (mode) => {
    setBusy(true)
    setError('')
    try {
      if (mode === 'link') {
        const item = inventory.items.find((i) => i.code === unknown.linkTo)
        await api.assignBarcode(unknown.linkTo, unknown.barcode)
        addLine(item.code, item.name, item.uom)
        toast.success(`Barcode linked to ${item.name}.`)
      } else {
        const res = await api.createPosStockItem({ name: unknown.newName, uom: 'Nos', group: inventory.groups.includes('Products') ? 'Products' : '', barcode: unknown.barcode })
        const created = res?.data
        addLine(created.code, unknown.newName.trim(), 'Nos')
        toast.success(`${unknown.newName.trim()} added to inventory.`)
      }
      setUnknown(null)
    } catch (err) {
      setError(err?.message || 'Could not save.')
    } finally {
      setBusy(false)
      inputRef.current?.focus()
    }
  }

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await api.receiveScannedStock({ warehouse, lines: lines.map((l) => ({ item: l.item, qty: l.qty })) })
      toast.success(`Received ${lines.length} item${lines.length === 1 ? '' : 's'} into stock.`)
      onDone(res?.data?.inventory)
    } catch (err) {
      setError(err?.message || 'Could not receive the stock.')
      setBusy(false)
    }
  }

  return (
    <Modal
      wide
      title="Scan stock in"
      subtitle="Scan each product with a barcode scanner or your phone camera. Scanning the same product again adds one more."
      busy={busy}
      onClose={onClose}
      onSubmit={submitInput}
      footer={
        <footer>
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="is-primary" disabled={busy || !lines.length} onClick={save}>
            {busy ? 'Saving…' : `Receive ${lines.reduce((s, l) => s + l.qty, 0) || ''} into stock`}
          </button>
        </footer>
      }
    >
      <div className="pa-grid-2">
        <label>
          Receive into
          <select value={warehouse} onChange={(e) => setWarehouse(e.target.value)}>
            {inventory.warehouses.map((w) => (
              <option key={w} value={w}>
                {w.replace(/\s+-\s+[A-Z0-9]{1,6}$/, '')}
              </option>
            ))}
          </select>
        </label>
        <label>
          Barcode
          <input ref={inputRef} autoFocus value={input} onChange={(e) => setInput(e.target.value)} placeholder="Scan now…" inputMode="numeric" />
        </label>
      </div>
      <div className="pa-actions" style={{ marginBottom: 12 }}>
        <button type="button" className="pa-btn" onClick={() => { setError(''); setCamera((on) => !on) }}>
          {camera ? 'Stop camera' : 'Scan with camera'}
        </button>
      </div>
      <p className="pa-hint" style={{ marginTop: -4 }}>
        With a barcode scanner, keep the cursor in the Barcode box and scan; each scan adds one. You can also type the number and press Enter.
      </p>
      {camera ? <CameraScanner onCode={handleCode} onError={(message) => { setError(message); setCamera(false) }} /> : null}

      {unknown ? (
        <div className="pa-unknown">
          <strong>New barcode: {unknown.barcode}</strong>
          <p className="pa-sub">{unknown.suggestion ? `Looks like “${unknown.suggestion}”.` : 'This barcode is not linked to any item yet.'}</p>
          <div className="pa-grid-2">
            <label>
              Link to an existing item
              <select value={unknown.linkTo} onChange={(e) => setUnknown({ ...unknown, linkTo: e.target.value })}>
                <option value="">Choose an item</option>
                {inventory.items.map((i) => (
                  <option key={i.code} value={i.code}>
                    {i.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Or create a new item
              <input value={unknown.newName} maxLength={140} onChange={(e) => setUnknown({ ...unknown, newName: e.target.value })} placeholder="Product name" />
            </label>
          </div>
          <div className="pa-actions">
            <button type="button" className="pa-btn" disabled={busy || !unknown.linkTo} onClick={() => resolveUnknown('link')}>
              Link barcode
            </button>
            <button type="button" className="pa-btn is-primary" disabled={busy || !unknown.newName.trim()} onClick={() => resolveUnknown('create')}>
              Create item
            </button>
            <button type="button" className="pa-btn" disabled={busy} onClick={() => setUnknown(null)}>
              Skip
            </button>
          </div>
        </div>
      ) : null}

      {lines.length ? (
        <div className="pa-table-wrap" style={{ marginBottom: 12 }}>
          <table className="pa-table">
            <thead>
              <tr>
                <th>Item</th>
                <th className="num">Quantity</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.item}>
                  <td>
                    <strong>{line.name}</strong>
                    <small>{line.item}</small>
                  </td>
                  <td className="num">
                    <input
                      type="number"
                      min="1"
                      step="any"
                      value={line.qty}
                      aria-label={`Quantity of ${line.name}`}
                      onChange={(e) => setLines((current) => current.map((l) => (l.item === line.item ? { ...l, qty: Math.max(Number(e.target.value) || 0, 0) } : l)))}
                      style={{ width: 80, height: 34, textAlign: 'right' }}
                    />{' '}
                    {line.uom}
                  </td>
                  <td className="num">
                    <button type="button" className="pa-link-btn" onClick={() => setLines((current) => current.filter((l) => l.item !== line.item))}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="pa-empty">Nothing scanned yet.</p>
      )}
      {lines.length ? <p className="pa-hint">Total: {qty(lines.reduce((s, l) => s + l.qty, 0))} units of {lines.length} item(s).</p> : null}
      {error ? <p className="pa-error">{error}</p> : null}
    </Modal>
  )
}
