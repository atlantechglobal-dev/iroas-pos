import { useEffect, useMemo, useState } from 'react'
import { DashboardLayout } from '@/shared/ui/layout/DashboardLayout'
import { useToast } from '@/shared/ui/feedback/ToastProvider'
import { usePosResource } from '@/shared/hooks/usePosResource'
import { api } from '@/shared/lib/api'
import { PosResourceNote } from '@/features/dashboard/PosAdmin/posAdminShared'
import '@/features/dashboard/PosAdmin/PosAdmin.css'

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

  useEffect(() => {
    if (data) setDraft(draftFrom(data))
  }, [data])

  const saved = useMemo(() => draftFrom(data), [data])
  const enabled = draft.rows.filter((row) => row.enabled).map((row) => row.name)
  const dirty =
    JSON.stringify(enabled) !== JSON.stringify(saved.rows.filter((row) => row.enabled).map((row) => row.name)) ||
    draft.defaultMode !== saved.defaultMode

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
            Choose how customers can pay. Every method you turn on appears on the payment screen, and a bill can be split across
            several methods, for example part cash and part card.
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
            {draft.rows.map((row) => (
              <div className="pa-mode" key={row.name}>
                <div>
                  <strong>{row.name}</strong>
                  <small>{row.type === 'New' ? 'New, saved when you click Save' : row.type || 'Payment method'}</small>
                </div>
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
                <button
                  type="button"
                  className="pa-switch"
                  role="switch"
                  aria-checked={row.enabled}
                  aria-label={`Accept ${row.name}`}
                  onClick={() => setEnabled(row.name, !row.enabled)}
                />
              </div>
            ))}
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
    </DashboardLayout>
  )
}

export default PaymentMethods
