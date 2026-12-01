import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { DashboardLayout } from '@/shared/ui/layout/DashboardLayout'
import { useToast } from '@/shared/ui/feedback/ToastProvider'
import { usePosResource } from '@/shared/hooks/usePosResource'
import { api } from '@/shared/lib/api'
import { ROUTES } from '@/shared/constants/routes'
import { Modal, PosResourceNote } from '@/features/dashboard/PosAdmin/posAdminShared'
import '@/features/dashboard/PosAdmin/PosAdmin.css'

const KINDS = [
  { key: 'cash', label: 'Cash', hint: 'Notes and coins at the counter.' },
  { key: 'card', label: 'Card machine', hint: 'Tap or swipe on your card machine (Yoco, SnapScan, iKhokha…).' },
  { key: 'eft', label: 'EFT / bank transfer', hint: 'Guests transfer to your bank account. Details show on the website and bill.' },
  { key: 'qr', label: 'QR wallet', hint: 'Guests scan your SnapScan or Zapper code with their phone.' },
  { key: 'online', label: 'Online payment', hint: 'Paid online through your payment gateway.' },
]
const SA_BANKS = ['ABSA', 'Capitec', 'FNB', 'Nedbank', 'Standard Bank', 'Investec', 'TymeBank', 'Discovery Bank', 'African Bank']

function summary(details) {
  if (!details) return 'Not set up'
  if (details.kind === 'eft') return details.accountNumber ? `EFT · ${details.bankName} ••••${details.accountNumber.slice(-4)}` : 'EFT · add bank details'
  if (details.kind === 'qr') return details.qrImage || details.paymentLink ? `QR wallet · ${details.walletName}` : 'QR wallet · upload your QR code'
  if (details.kind === 'card') return details.terminal ? `Card machine · ${details.terminal}` : 'Card machine'
  if (details.kind === 'online') return details.gateway ? `Online · ${details.gateway}` : 'Online · choose a gateway'
  return 'Cash'
}

function needsDetails(details) {
  if (!details) return false
  if (details.kind === 'eft') return !details.accountNumber
  if (details.kind === 'qr') return !details.qrImage && !details.paymentLink
  if (details.kind === 'online') return !details.gateway
  return false
}

function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

function DetailsModal({ mode, setup, onClose, onSaved }) {
  const toast = useToast()
  const start = mode.details || {}
  const [form, setForm] = useState({
    kind: start.kind || 'card',
    bankName: start.bankName || '',
    accountHolder: start.accountHolder || '',
    accountNumber: start.accountNumber || '',
    branchCode: start.branchCode || '',
    accountType: start.accountType || 'Cheque',
    referenceHint: start.referenceHint || 'Your order number',
    walletName: start.walletName || (/zapper/i.test(mode.name) ? 'Zapper' : /snapscan/i.test(mode.name) ? 'SnapScan' : mode.name),
    qrImage: start.qrImage || '',
    paymentLink: start.paymentLink || '',
    terminal: start.terminal || '',
    gateway: start.gateway || '',
    showToGuests: start.showToGuests !== false,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (patch) => setForm((current) => ({ ...current, ...patch }))

  const pickQr = async (event) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (file.size > 400_000) {
      setError('The QR image must be under 400 KB.')
      return
    }
    set({ qrImage: await readFile(file) })
  }

  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await api.savePosPaymentDetails(mode.name, form)
      toast.success(`${mode.name} saved.`)
      onSaved(res?.data)
    } catch (err) {
      setError(err?.message || 'Could not save.')
      setBusy(false)
    }
  }

  return (
    <Modal
      wide
      title={mode.name}
      subtitle="How customers pay with this method."
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <footer>
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="is-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </footer>
      }
    >
      <label>
        Type
        <select value={form.kind} onChange={(e) => set({ kind: e.target.value })}>
          {KINDS.map((k) => (
            <option key={k.key} value={k.key}>
              {k.label}
            </option>
          ))}
        </select>
      </label>
      <p className="pa-hint">{KINDS.find((k) => k.key === form.kind)?.hint}</p>

      {form.kind === 'eft' ? (
        <>
          <div className="pa-grid-2">
            <label>
              Bank
              <input list="sa-banks" value={form.bankName} onChange={(e) => set({ bankName: e.target.value })} placeholder="e.g. FNB" />
              <datalist id="sa-banks">
                {SA_BANKS.map((bank) => (
                  <option key={bank} value={bank} />
                ))}
              </datalist>
            </label>
            <label>
              Account holder
              <input value={form.accountHolder} onChange={(e) => set({ accountHolder: e.target.value })} placeholder="Business name on the account" />
            </label>
            <label>
              Account number
              <input inputMode="numeric" value={form.accountNumber} onChange={(e) => set({ accountNumber: e.target.value })} />
            </label>
            <label>
              Branch code
              <input inputMode="numeric" value={form.branchCode} onChange={(e) => set({ branchCode: e.target.value })} placeholder="e.g. 250655" />
            </label>
            <label>
              Account type
              <select value={form.accountType} onChange={(e) => set({ accountType: e.target.value })}>
                {(setup.accountTypes || ['Cheque', 'Current', 'Savings', 'Business']).map((type) => (
                  <option key={type}>{type}</option>
                ))}
              </select>
            </label>
            <label>
              Payment reference
              <input value={form.referenceHint} onChange={(e) => set({ referenceHint: e.target.value })} />
            </label>
          </div>
        </>
      ) : null}

      {form.kind === 'qr' ? (
        <>
          <div className="pa-grid-2">
            <label>
              Wallet
              <select value={form.walletName} onChange={(e) => set({ walletName: e.target.value })}>
                {[...new Set(['SnapScan', 'Zapper', form.walletName])].map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
            <label>
              Payment link (optional)
              <input value={form.paymentLink} onChange={(e) => set({ paymentLink: e.target.value })} placeholder="https://pos.snapscan.io/qr/…" />
            </label>
          </div>
          <label>
            Merchant QR code
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={pickQr} style={{ paddingTop: 9 }} />
          </label>
          <p className="pa-hint">Download your QR code from the SnapScan or Zapper merchant portal and upload it here.</p>
          {form.qrImage ? (
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 12 }}>
              <img src={form.qrImage} alt="Merchant QR code preview" width={120} height={120} style={{ objectFit: 'contain', border: '1px solid #ece8df', borderRadius: 12 }} />
              <button type="button" className="pa-link-btn" onClick={() => set({ qrImage: '' })}>
                Remove QR
              </button>
            </div>
          ) : null}
        </>
      ) : null}

      {form.kind === 'card' ? (
        <label>
          Card machine (optional)
          <input value={form.terminal} onChange={(e) => set({ terminal: e.target.value })} placeholder="e.g. Yoco Khumo, SnapScan Speedpoint" />
        </label>
      ) : null}

      {form.kind === 'online' ? (
        setup.gateways?.length ? (
          <label>
            Payment gateway
            <select value={form.gateway} onChange={(e) => set({ gateway: e.target.value })}>
              <option value="">Choose a gateway</option>
              {setup.gateways.map((g) => (
                <option key={g.id} value={g.name}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="pa-note">
            No payment gateway is connected yet. Connect Yoco, Payfast, Ozow, Peach or Paystack in{' '}
            <Link to={ROUTES.INTEGRATIONS} style={{ color: '#5e9124', fontWeight: 700 }}>
              Integrations
            </Link>
            .
          </p>
        )
      ) : null}

      {form.kind === 'eft' || form.kind === 'qr' ? (
        <label style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <input type="checkbox" checked={form.showToGuests} onChange={(e) => set({ showToGuests: e.target.checked })} style={{ height: 18, width: 18 }} />
          Show to guests on the website and table QR checkout
        </label>
      ) : null}
      {error ? <p className="pa-error">{error}</p> : null}
    </Modal>
  )
}

function draftFrom(data) {
  const modes = data?.modes || []
  return {
    rows: modes.map((mode) => ({ name: mode.name, type: mode.type, enabled: mode.enabled })),
    defaultMode: modes.find((mode) => mode.isDefault)?.name || modes.find((mode) => mode.enabled)?.name || '',
  }
}

function PaymentMethods() {
  const toast = useToast()
  const setup = usePosResource(api.getPosPaymentSetup)
  const data = setup.data
  const [draft, setDraft] = useState(() => draftFrom(null))
  const [newMode, setNewMode] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(null)

  useEffect(() => {
    if (data) setDraft(draftFrom(data))
  }, [data])

  const saved = useMemo(() => draftFrom(data), [data])
  const enabled = draft.rows.filter((row) => row.enabled).map((row) => row.name)
  const dirty =
    JSON.stringify(enabled) !== JSON.stringify(saved.rows.filter((row) => row.enabled).map((row) => row.name)) ||
    draft.defaultMode !== saved.defaultMode
  const detailsByName = useMemo(() => new Map((data?.modes || []).map((m) => [m.name, m])), [data])

  const setEnabled = (name, on) => {
    setDraft((current) => {
      const rows = current.rows.map((row) => (row.name === name ? { ...row, enabled: on } : row))
      const stillOn = rows.filter((row) => row.enabled).map((row) => row.name)
      const defaultMode = stillOn.includes(current.defaultMode) ? current.defaultMode : stillOn[0] || ''
      return { rows, defaultMode }
    })
  }

  const addMode = (name) => {
    const clean = name.trim().replace(/\s+/g, ' ')
    if (!clean) return
    const existing = draft.rows.find((row) => row.name.toLowerCase() === clean.toLowerCase())
    if (existing) setEnabled(existing.name, true)
    else {
      setDraft((current) => ({
        rows: [...current.rows, { name: clean, type: 'New', enabled: true }],
        defaultMode: current.defaultMode || clean,
      }))
    }
    setNewMode('')
  }

  const save = async () => {
    setBusy(true)
    try {
      const res = await api.savePosPaymentModes({ modes: enabled, defaultMode: draft.defaultMode })
      setup.replaceData(res?.data)
      toast.success('Payment methods saved. They now show at checkout and in URY POS.')
    } catch (err) {
      toast.error(err?.message || 'Could not save payment methods.')
    } finally {
      setBusy(false)
    }
  }

  const suggestions = (data?.suggested || []).filter((name) => !draft.rows.some((row) => row.name === name))

  return (
    <DashboardLayout pageClassName="pos-admin-page" activeNav="payment-methods">
      <div className="pa-head">
        <div>
          <p className="pa-kicker">POS management</p>
          <h1>Payment Methods</h1>
          <p className="pa-desc">
            Choose how customers can pay and set each method up: bank details for EFT, your SnapScan or Zapper QR code, or your
            card machine. Methods that are on appear on the payment screen, and a bill can be split across several of them.
          </p>
        </div>
      </div>

      <PosResourceNote resource={setup} what="payment methods" />

      {data ? (
        <section className="pa-card">
          <div className="pa-card-head">
            <div>
              <h2>Accepted at checkout</h2>
              <p className="pa-sub">The default method is filled in first when taking payment.</p>
            </div>
            <span className="pa-pill">{enabled.length} on</span>
          </div>
          <div className="pa-mode-list">
            {draft.rows.map((row) => {
              const live = detailsByName.get(row.name)
              const details = live?.details
              return (
                <div className="pa-mode" key={row.name}>
                  <div>
                    <strong>{row.name}</strong>
                    <small>
                      {row.type === 'New' ? 'New, saved when you click Save' : summary(details)}
                      {row.enabled && needsDetails(details) ? (
                        <>
                          {' '}
                          <span className="pa-pill is-warn">Needs details</span>
                        </>
                      ) : null}
                    </small>
                  </div>
                  <div className="pa-row-actions">
                    {live ? (
                      <button type="button" className="pa-btn is-small" onClick={() => setEditing(live)}>
                        Set up
                      </button>
                    ) : null}
                    <label className="pa-default">
                      <input
                        type="radio"
                        name="default-mode"
                        disabled={!row.enabled}
                        checked={draft.defaultMode === row.name}
                        onChange={() => setDraft((current) => ({ ...current, defaultMode: row.name }))}
                      />
                      Default
                    </label>
                  </div>
                  <button
                    type="button"
                    className="pa-switch"
                    role="switch"
                    aria-checked={row.enabled}
                    aria-label={`Accept ${row.name}`}
                    onClick={() => setEnabled(row.name, !row.enabled)}
                  />
                </div>
              )
            })}
          </div>

          {suggestions.length ? (
            <>
              <p className="pa-sub" style={{ margin: '16px 0 8px', fontWeight: 700 }}>
                Popular in South Africa
              </p>
              <div className="pa-chips">
                {suggestions.map((name) => (
                  <button key={name} type="button" className="pa-chip" onClick={() => addMode(name)}>
                    + {name}
                  </button>
                ))}
              </div>
            </>
          ) : null}

          <div className="pa-add-row">
            <input
              value={newMode}
              maxLength={60}
              placeholder="Add another method, e.g. Voucher"
              onChange={(e) => setNewMode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addMode(newMode)
                }
              }}
            />
            <button type="button" className="pa-btn" disabled={!newMode.trim()} onClick={() => addMode(newMode)}>
              Add
            </button>
          </div>

          <div className="pa-savebar">
            <span>{dirty ? 'You have unsaved changes.' : 'Saved.'}</span>
            <button type="button" className="pa-btn" disabled={!dirty || busy} onClick={() => setDraft(saved)}>
              Reset
            </button>
            <button type="button" className="pa-btn is-primary" disabled={!dirty || busy || !enabled.length} onClick={save}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </section>
      ) : null}

      {editing && data ? (
        <DetailsModal
          key={editing.name}
          mode={editing}
          setup={data}
          onClose={() => setEditing(null)}
          onSaved={(next) => {
            if (next) setup.replaceData(next)
            setEditing(null)
          }}
        />
      ) : null}
    </DashboardLayout>
  )
}

export default PaymentMethods
