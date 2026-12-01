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
  const uoms = inventory.uoms?.length ? inventory.uoms : ['Nos']
  const [warehouse, setWarehouse] = useState(stores)
  const [input, setInput] = useState('')
  const [lines, setLines] = useState([])
  const [looking, setLooking] = useState(0)
  const [camera, setCamera] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef(null)
  const lastScan = useRef({ code: '', at: 0 })
  const pending = useRef(new Map())

  const keyOf = (line) => line.item || `new:${line.barcode}`
  const update = (key, patch) => setLines((current) => current.map((l) => (keyOf(l) === key ? { ...l, ...patch } : l)))

  const addLine = (line, count = 1) =>
    setLines((current) => {
      const key = keyOf(line)
      const found = current.find((l) => keyOf(l) === key)
      if (found) return current.map((l) => (keyOf(l) === key ? { ...l, qty: l.qty + count } : l))
      return [{ ...line, qty: count }, ...current]
    })

  const byName = (name) => {
    const n = String(name || '').trim().toLowerCase()
    return n ? inventory.items.find((i) => i.name.trim().toLowerCase() === n) : null
  }

  const handleCode = async (raw) => {
    const code = String(raw || '').trim()
    if (!code) return
    const now = Date.now()
    if (code === lastScan.current.code && now - lastScan.current.at < 1200) return
    lastScan.current = { code, at: now }
    setError('')
    const local = inventory.items.find((i) => i.barcodes?.includes(code) || i.code === code)
    if (local) return addLine({ item: local.code, name: local.name, uom: local.uom })
    if (lines.some((l) => !l.item && l.barcode === code)) return addLine({ barcode: code })
    if (pending.current.has(code)) {
      pending.current.set(code, pending.current.get(code) + 1)
      return
    }
    pending.current.set(code, 1)
    setLooking((n) => n + 1)
    try {
      const found = (await api.lookupBarcode(code))?.data
      const count = pending.current.get(code) || 1
      if (found?.found) {
        if (found.isStockItem && !found.disabled) addLine({ item: found.item, name: found.itemName, uom: found.uom }, count)
        else setError(`${found.itemName} does not keep stock, so it cannot be received.`)
        return
      }
      const suggestion = found?.suggestion
      const same = byName(suggestion?.name)
      if (same) addLine({ item: same.code, name: same.name, uom: same.uom, barcode: code, linked: true }, count)
      else addLine({ barcode: code, name: suggestion?.name || '', uom: uoms.includes(suggestion?.uom) ? suggestion.uom : uoms[0], source: suggestion?.source || '' }, count)
    } catch (err) {
      setError(err?.message || 'Could not look up this barcode.')
    } finally {
      pending.current.delete(code)
      setLooking((n) => n - 1)
    }
  }

  const submitInput = () => {
    const code = input
    setInput('')
    handleCode(code)
    inputRef.current?.focus()
  }

  const useExisting = (line, itemCode) => {
    const item = inventory.items.find((i) => i.code === itemCode)
    if (!item) return
    setLines((current) => {
      const rest = current.filter((l) => keyOf(l) !== keyOf(line))
      const other = rest.find((l) => l.item === item.code)
      if (other) return rest.map((l) => (l === other ? { ...l, qty: l.qty + line.qty, barcode: l.barcode || line.barcode } : l))
      return [{ item: item.code, name: item.name, uom: item.uom, barcode: line.barcode, linked: true, qty: line.qty }, ...rest]
    })
  }

  const unnamed = lines.filter((l) => !l.item && !l.name.trim()).length
  const total = lines.reduce((s, l) => s + (Number(l.qty) || 0), 0)

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await api.receiveScannedStock({
        warehouse,
        lines: lines.map((l) => (l.item ? { item: l.item, qty: l.qty, barcode: l.linked ? l.barcode : undefined } : { barcode: l.barcode, name: l.name.trim(), uom: l.uom, qty: l.qty })),
      })
      const created = lines.filter((l) => !l.item).length
      toast.success(`Received ${lines.length} item${lines.length === 1 ? '' : 's'} into stock${created ? `, ${created} new` : ''}.`)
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
      subtitle="Scan each product. Known products are counted; new barcodes are looked up online and filled in for you."
      busy={busy}
      onClose={onClose}
      onSubmit={submitInput}
      footer={
        <footer>
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="is-primary" disabled={busy || !lines.length || unnamed > 0 || looking > 0} onClick={save}>
            {busy ? 'Saving…' : `Receive ${total || ''} into stock`}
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
        {looking ? <span className="pa-hint">Looking up product…</span> : null}
      </div>
      <p className="pa-hint" style={{ marginTop: -4 }}>
        With a barcode scanner, keep the cursor in the Barcode box and scan; each scan adds one. You can also type the number and press Enter.
      </p>
      {camera ? <CameraScanner onCode={handleCode} onError={(message) => { setError(message); setCamera(false) }} /> : null}

      {lines.length ? (
        <div className="pa-table-wrap" style={{ marginBottom: 12 }}>
          <table className="pa-table pa-scan-table">
            <thead>
              <tr>
                <th>Item</th>
                <th>Unit</th>
                <th className="num">Quantity</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => {
                const key = keyOf(line)
                return (
                  <tr key={key} className={line.item ? '' : 'is-new'}>
                    <td>
                      {line.item ? (
                        <>
                          <strong>{line.name}</strong>
                          <small>{line.linked ? `Barcode ${line.barcode} will be linked` : line.item}</small>
                        </>
                      ) : (
                        <>
                          <input
                            value={line.name}
                            maxLength={140}
                            placeholder="Type the product name"
                            aria-label={`Name for barcode ${line.barcode}`}
                            onChange={(e) => update(key, { name: e.target.value })}
                            className={line.name.trim() ? '' : 'is-missing'}
                          />
                          <small>
                            New item · {line.barcode} · {line.source ? `name from ${line.source}` : 'not found online, type the name'}
                          </small>
                          {inventory.items.length ? (
                            <select value="" aria-label="Same as an existing item" onChange={(e) => useExisting(line, e.target.value)}>
                              <option value="">…or it is an item I already have</option>
                              {inventory.items.map((i) => (
                                <option key={i.code} value={i.code}>
                                  {i.name}
                                </option>
                              ))}
                            </select>
                          ) : null}
                        </>
                      )}
                    </td>
                    <td>
                      {line.item ? (
                        line.uom
                      ) : (
                        <select value={line.uom} aria-label="Unit" onChange={(e) => update(key, { uom: e.target.value })}>
                          {uoms.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="num">
                      <input
                        type="number"
                        min="1"
                        step="any"
                        value={line.qty}
                        aria-label={`Quantity of ${line.name || line.barcode}`}
                        onChange={(e) => update(key, { qty: Math.max(Number(e.target.value) || 0, 0) })}
                        style={{ width: 80, height: 34, textAlign: 'right' }}
                      />
                    </td>
                    <td className="num">
                      <button type="button" className="pa-link-btn" onClick={() => setLines((current) => current.filter((l) => keyOf(l) !== key))}>
                        Remove
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="pa-empty">Nothing scanned yet.</p>
      )}
      {lines.length ? (
        <p className="pa-hint">
          Total: {qty(total)} units of {lines.length} item(s).{unnamed ? ` Type a name for ${unnamed} new item${unnamed === 1 ? '' : 's'} to continue.` : ''}
        </p>
      ) : null}
      {error ? <p className="pa-error">{error}</p> : null}
    </Modal>
  )
}
