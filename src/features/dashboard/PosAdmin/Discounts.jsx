import { useState } from 'react'
import { Link } from 'react-router-dom'
import { DashboardLayout } from '@/shared/ui/layout/DashboardLayout'
import { useToast } from '@/shared/ui/feedback/ToastProvider'
import { usePosResource } from '@/shared/hooks/usePosResource'
import { api } from '@/shared/lib/api'
import { ROUTES } from '@/shared/constants/routes'
import { PosResourceNote, money } from '@/features/dashboard/PosAdmin/posAdminShared'
import '@/features/dashboard/PosAdmin/PosAdmin.css'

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
                <p className="pa-sub">The last {data.discountedOrders.length || ''} paid bills with a discount.</p>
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
