import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { DashboardLayout } from '@/shared/ui/layout/DashboardLayout'
import { useToast } from '@/shared/ui/feedback/ToastProvider'
import { usePosResource } from '@/shared/hooks/usePosResource'
import { api } from '@/shared/lib/api'
import { ROUTES } from '@/shared/constants/routes'
import { PosResourceNote, money } from '@/features/dashboard/PosAdmin/posAdminShared'
import '@/features/dashboard/PosAdmin/PosAdmin.css'

const ROLES = [
  { role: 'URY Cashier', label: 'Cashier', hint: 'Takes payment at the counter.' },
  { role: 'URY Captain', label: 'Captain / waiter', hint: 'Takes orders at the table.' },
  { role: 'URY Manager', label: 'Manager', hint: 'Runs the shift.' },
]

function RoleLimits({ data, onSaved }) {
  const toast = useToast()
  const initial = () => Object.fromEntries(ROLES.map(({ role }) => [role, String(data.discountLimits?.[role] ?? 100)]))
  const [limits, setLimits] = useState(initial)
  const [busy, setBusy] = useState(false)
  useEffect(() => setLimits(initial()), [data.discountLimits])

  if (!data.discountLimits) {
    return (
      <section className="pa-card">
        <h2>Discount limit per role</h2>
        <p className="pa-sub">Discount rules need the latest IROAS add-on on your POS. Please contact IROAS support.</p>
      </section>
    )
  }

  const dirty = ROLES.some(({ role }) => Number(limits[role]) !== Number(data.discountLimits[role]))
  const valid = ROLES.every(({ role }) => limits[role] !== '' && Number(limits[role]) >= 0 && Number(limits[role]) <= 100)

  const save = async () => {
    setBusy(true)
    try {
      const res = await api.savePosDiscountLimits(Object.fromEntries(ROLES.map(({ role }) => [role, Number(limits[role])])))
      onSaved(res?.data)
      toast.success('Discount limits saved. URY POS enforces them straight away.')
    } catch (err) {
      toast.error(err?.message || 'Could not save discount limits.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="pa-card">
      <div className="pa-card-head">
        <div>
          <h2>Discount limit per role</h2>
          <p className="pa-sub">The most each role can take off a bill. Above the limit, a manager has to apply the discount. You as the owner have no limit.</p>
        </div>
      </div>
      <div className="pa-table-wrap">
        <table className="pa-table">
          <thead>
            <tr>
              <th>Role</th>
              <th className="num">Max discount</th>
            </tr>
          </thead>
          <tbody>
            {ROLES.map(({ role, label, hint }) => (
              <tr key={role}>
                <td>
                  <strong>{label}</strong>
                  <small>{hint}</small>
                </td>
                <td className="num">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={limits[role]}
                    aria-label={`${label} max discount %`}
                    onChange={(e) => setLimits((current) => ({ ...current, [role]: e.target.value }))}
                    style={{ width: 90, height: 38, border: '1px solid #ece8df', borderRadius: 10, padding: '0 10px', font: 'inherit', textAlign: 'right' }}
                  />{' '}
                  %
                </td>
              </tr>
            ))}
            <tr>
              <td>
                <strong>Owner</strong>
                <small>You, from this panel.</small>
              </td>
              <td className="num">
                <span className="pa-pill">No limit</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="pa-savebar">
        <span>{dirty ? 'You have unsaved changes.' : 'Saved.'}</span>
        <button type="button" className="pa-btn" disabled={!dirty || busy} onClick={() => setLimits(initial())}>
          Reset
        </button>
        <button type="button" className="pa-btn is-primary" disabled={!dirty || !valid || busy} onClick={save}>
          {busy ? 'Saving…' : 'Save limits'}
        </button>
      </div>
    </section>
  )
}

function Discounts() {
  const toast = useToast()
  const setup = usePosResource(api.getPosPaymentSetup)
  const [busy, setBusy] = useState(false)
  const data = setup.data

  const toggle = async () => {
    setBusy(true)
    try {
      const res = await api.setPosDiscountEnabled(!data.discountEnabled)
      setup.replaceData(res?.data)
      toast.success(res?.data?.discountEnabled ? 'Discounts are on at checkout.' : 'Discounts are off.')
    } catch (err) {
      toast.error(err?.message || 'Could not change discounts.')
    } finally {
      setBusy(false)
    }
  }

  const totalGiven = (data?.discountedOrders || []).reduce((sum, row) => sum + row.amount, 0)

  return (
    <DashboardLayout pageClassName="pos-admin-page" activeNav="discounts">
      <div className="pa-head">
        <div>
          <p className="pa-kicker">POS management</p>
          <h1>Discounts</h1>
          <p className="pa-desc">
            Let your team give a percentage discount on a bill at checkout. The setting applies here and in URY POS.
          </p>
        </div>
      </div>

      <PosResourceNote resource={setup} what="discount settings" />

      {data ? (
        <>
          <section className="pa-card">
            <div className="pa-setting">
              <div>
                <h2>Allow discounts at checkout</h2>
                <p className="pa-sub">
                  {data.discountEnabled
                    ? 'On. Cashiers and managers can take a % off the bill before payment.'
                    : 'Off. Bills are charged at full menu price.'}
                </p>
              </div>
              <button
                type="button"
                className="pa-switch"
                role="switch"
                aria-checked={data.discountEnabled}
                aria-label="Allow discounts at checkout"
                disabled={busy}
                onClick={toggle}
              />
            </div>
          </section>

          <RoleLimits data={data} onSaved={(next) => setup.replaceData(next)} />

          <section className="pa-card">
            <h2>How to give a discount</h2>
            <p className="pa-sub" style={{ marginBottom: 10 }}>
              Open an order in <Link to={ROUTES.ORDERS} style={{ color: '#5e9124', fontWeight: 700 }}>Incoming Orders</Link>, choose
              Payment, enter the discount % and apply it. The total updates before you take payment. In URY POS the same discount
              field appears on the payment screen.
            </p>
            <p className="pa-sub">For deal prices on fixed item sets, use Combos instead.</p>
          </section>

          <section className="pa-card">
            <div className="pa-card-head">
              <div>
                <h2>Recent discounted bills</h2>
                <p className="pa-sub">Paid bills that had a discount, newest first.</p>
              </div>
              {data.discountedOrders.length ? (
                <span className="pa-pill is-warn">Given: {money(totalGiven, data.currency)}</span>
              ) : null}
            </div>
            {data.discountedOrders.length ? (
              <div className="pa-table-wrap">
                <table className="pa-table">
                  <thead>
                    <tr>
                      <th>Bill</th>
                      <th>Date</th>
                      <th>Customer</th>
                      <th className="num">Discount</th>
                      <th className="num">Paid</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.discountedOrders.map((row) => (
                      <tr key={row.id}>
                        <td>{row.id}</td>
                        <td>{row.date}</td>
                        <td>{row.customer}</td>
                        <td className="num">
                          {money(row.amount, row.currency || data.currency)}
                          {row.percent ? <small>{row.percent}%</small> : null}
                        </td>
                        <td className="num">{money(row.total, row.currency || data.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="pa-empty">No discounted bills yet.</p>
            )}
          </section>
        </>
      ) : null}
    </DashboardLayout>
  )
}

export default Discounts
