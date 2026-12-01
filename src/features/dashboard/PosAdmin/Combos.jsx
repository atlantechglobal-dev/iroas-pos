import { useEffect, useMemo, useState } from 'react'
import { DashboardLayout } from '@/shared/ui/layout/DashboardLayout'
import { useToast } from '@/shared/ui/feedback/ToastProvider'
import { useConfirm } from '@/shared/ui/feedback/ConfirmDialog'
import { usePosResource } from '@/shared/hooks/usePosResource'
import { api } from '@/shared/lib/api'
import { Modal, PosResourceNote, money, qty } from '@/features/dashboard/PosAdmin/posAdminShared'
import '@/features/dashboard/PosAdmin/PosAdmin.css'

const EMPTY_LINE = { item: '', qty: 1 }

function ComboModal({ combo, options, comboCodes, currency, onClose, onSaved }) {
  const toast = useToast()
  const editing = Boolean(combo)
  const catalog = useMemo(() => (options?.items || []).filter((item) => !comboCodes.has(item.code)), [options, comboCodes])
  const [form, setForm] = useState(() => ({
    name: combo?.name || '',
    rate: combo ? String(combo.rate) : '',
    course: combo?.course || (options?.courses || []).find((c) => /combo/i.test(c)) || '',
    components: combo ? combo.components.map((c) => ({ item: c.item, qty: c.qty })) : [{ ...EMPTY_LINE }, { ...EMPTY_LINE }],
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (patch) => setForm((current) => ({ ...current, ...patch }))
  const setLine = (index, patch) =>
    set({ components: form.components.map((line, i) => (i === index ? { ...line, ...patch } : line)) })

  const separate = form.components.reduce((sum, line) => {
    const item = catalog.find((entry) => entry.code === line.item)
    return sum + (item ? item.rate * (Number(line.qty) || 0) : 0)
  }, 0)
  const saving = separate - (Number(form.rate) || 0)

  const submit = async () => {
    setBusy(true)
    setError('')
    const payload = {
      name: form.name,
      rate: Number(form.rate),
      course: form.course,
      components: form.components.filter((line) => line.item).map((line) => ({ item: line.item, qty: Number(line.qty) })),
    }
    try {
      const res = editing ? await api.updatePosCombo(combo.code, payload) : await api.createPosCombo(payload)
      toast.success(editing ? `${form.name.trim()} updated.` : `${form.name.trim()} is on your menu.`)
      onSaved(res?.data)
    } catch (err) {
      setError(err?.message || 'Could not save the combo.')
      setBusy(false)
    }
  }

  return (
    <Modal
      wide
      title={editing ? 'Edit combo' : 'New combo'}
      subtitle="Group menu items into one deal, like a pizza with a juice. It sells as one item in the POS."
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <footer>
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="is-primary" disabled={busy || !form.name.trim() || !(Number(form.rate) > 0)}>
            {busy ? 'Saving…' : editing ? 'Save combo' : 'Create combo'}
          </button>
        </footer>
      }
    >
      <div className="pa-grid-2">
        <label>
          Combo name
          <input autoFocus maxLength={140} value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Pizza + Juice Deal" />
        </label>
        <label>
          Combo price
          <input type="number" min="0" step="0.01" value={form.rate} onChange={(e) => set({ rate: e.target.value })} />
        </label>
      </div>
      <label>
        Menu course
        <select value={form.course} onChange={(e) => set({ course: e.target.value })}>
          <option value="">No course</option>
          {(options?.courses || []).map((course) => (
            <option key={course}>{course}</option>
          ))}
        </select>
      </label>

      <p className="pa-hint" style={{ margin: '0 0 8px', fontWeight: 700, color: '#17171a' }}>
        Items in this combo
      </p>
      <div className="pa-lines">
        {form.components.map((line, index) => (
          <div className="pa-line" key={index}>
            <select value={line.item} onChange={(e) => setLine(index, { item: e.target.value })} aria-label={`Item ${index + 1}`}>
              <option value="">Choose a menu item</option>
              {catalog.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.name} · {money(item.rate, currency)}
                </option>
              ))}
            </select>
            <input
              type="number"
              min="1"
              max="100"
              step="1"
              value={line.qty}
              aria-label={`Quantity ${index + 1}`}
              onChange={(e) => setLine(index, { qty: e.target.value })}
            />
            <button
              type="button"
              aria-label="Remove item"
              disabled={form.components.length <= 1}
              onClick={() => set({ components: form.components.filter((_, i) => i !== index) })}
            >
              ×
            </button>
          </div>
        ))}
      </div>
      <button type="button" className="pa-link-btn" onClick={() => set({ components: [...form.components, { ...EMPTY_LINE }] })}>
        + Add another item
      </button>
      <div className="pa-sum">
        <span>
          Bought separately <strong>{money(separate, currency)}</strong>
        </span>
        <span>
          Customer saves <strong className={saving > 0 ? 'is-good' : ''}>{money(Math.max(saving, 0), currency)}</strong>
        </span>
      </div>
      {error ? <p className="pa-error">{error}</p> : null}
    </Modal>
  )
}

function Combos() {
  const toast = useToast()
  const confirm = useConfirm()
  const combos = usePosResource(api.getPosCombos)
  const [options, setOptions] = useState(null)
  const [currency, setCurrency] = useState('ZAR')
  const [editing, setEditing] = useState(null)
  const [busyCode, setBusyCode] = useState('')
  const data = combos.data
  const comboCodes = useMemo(() => new Set((data?.combos || []).map((combo) => combo.code)), [data])

  useEffect(() => {
    api
      .getPosMenuOptions()
      .then((res) => {
        setOptions(res?.data || null)
        if (res?.data?.currency) setCurrency(res.data.currency)
      })
      .catch(() => setOptions(null))
  }, [])

  const toggle = async (combo) => {
    setBusyCode(combo.code)
    try {
      const res = await api.setPosComboAvailable(combo.code, !combo.available)
      combos.replaceData(res?.data)
      toast.success(`${combo.name} is ${combo.available ? 'hidden from' : 'back on'} the menu.`)
    } catch (err) {
      toast.error(err?.message || 'Could not change the combo.')
    } finally {
      setBusyCode('')
    }
  }

  const remove = async (combo) => {
    const ok = await confirm({
      title: `Remove ${combo.name}?`,
      message: 'The combo is taken off your menu. Past orders keep it.',
      confirmLabel: 'Remove combo',
      tone: 'danger',
    })
    if (!ok) return
    setBusyCode(combo.code)
    try {
      const res = await api.deletePosCombo(combo.code)
      combos.replaceData(res?.data)
      toast.success(`${combo.name} removed.`)
    } catch (err) {
      toast.error(err?.message || 'Could not remove the combo.')
    } finally {
      setBusyCode('')
    }
  }

  return (
    <DashboardLayout pageClassName="pos-admin-page" activeNav="combos">
      <div className="pa-head">
        <div>
          <p className="pa-kicker">POS management</p>
          <h1>Combos</h1>
          <p className="pa-desc">
            Sell items together at one price, like a pizza with a juice. Combos go straight onto your POS menu and online
            ordering. Selling one takes each item out of stock.
          </p>
        </div>
        {data ? (
          <div className="pa-actions">
            <button type="button" className="pa-btn is-primary" disabled={!options} onClick={() => setEditing('new')}>
              New combo
            </button>
          </div>
        ) : null}
      </div>

      <PosResourceNote resource={combos} what="combos" />

      {data ? (
        data.combos.length ? (
          <div className="pa-combo-grid">
            {data.combos.map((combo) => {
              const separate = combo.components.reduce((sum, c) => sum + c.rate * c.qty, 0)
              return (
                <article key={combo.code} className={`pa-combo${combo.available ? '' : ' is-off'}`}>
                  <div className="pa-combo-top">
                    <div>
                      <h3>{combo.name}</h3>
                      <span className={`pa-pill${combo.available ? '' : ' is-muted'}`}>{combo.available ? 'On menu' : 'Hidden'}</span>{' '}
                      {combo.course ? <span className="pa-pill is-muted">{combo.course}</span> : null}
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div className="pa-combo-price">{money(combo.rate, currency)}</div>
                      {separate > combo.rate ? <small style={{ color: '#5e9124', fontWeight: 700 }}>Save {money(separate - combo.rate, currency)}</small> : null}
                    </div>
                  </div>
                  <ul>
                    {combo.components.map((c) => (
                      <li key={c.item}>
                        <span>
                          {qty(c.qty)} × {c.name}
                        </span>
                        <span>{c.stock == null ? '' : `${qty(c.stock)} in stock`}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="pa-combo-foot">
                    {combo.canMake != null ? (
                      <span className={`pa-pill${combo.canMake === 0 ? ' is-bad' : combo.canMake <= 5 ? ' is-warn' : ''}`}>
                        {combo.canMake === 0 ? 'Out of stock' : `Can make ${combo.canMake}`}
                      </span>
                    ) : null}
                    <div className="pa-row-actions">
                      <button
                        type="button"
                        className="pa-switch"
                        role="switch"
                        aria-checked={combo.available}
                        aria-label={`${combo.name} on menu`}
                        disabled={busyCode === combo.code}
                        onClick={() => toggle(combo)}
                      />
                      <button type="button" className="pa-btn is-small" disabled={!options || busyCode === combo.code} onClick={() => setEditing(combo)}>
                        Edit
                      </button>
                      <button type="button" className="pa-btn is-small is-danger" disabled={busyCode === combo.code} onClick={() => remove(combo)}>
                        Remove
                      </button>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        ) : (
          <section className="pa-card">
            <p className="pa-empty">
              No combos yet. Create one to sell items together at a deal price.
              <br />
              <br />
              <button type="button" className="pa-btn is-primary" disabled={!options} onClick={() => setEditing('new')}>
                New combo
              </button>
            </p>
          </section>
        )
      ) : null}

      {editing ? (
        <ComboModal
          combo={editing === 'new' ? null : editing}
          options={options}
          comboCodes={comboCodes}
          currency={currency}
          onClose={() => setEditing(null)}
          onSaved={(next) => {
            if (next) combos.replaceData(next)
            else combos.reload()
            setEditing(null)
          }}
        />
      ) : null}
    </DashboardLayout>
  )
}

export default Combos
