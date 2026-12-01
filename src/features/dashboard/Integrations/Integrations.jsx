import { Link } from 'react-router-dom'
import { DashboardLayout } from '@/shared/ui/layout/DashboardLayout'
import { usePosResource } from '@/shared/hooks/usePosResource'
import { api } from '@/shared/lib/api'
import { ROUTES } from '@/shared/constants/routes'
import { PosResourceNote } from '@/features/dashboard/PosAdmin/posAdminShared'
import { ConnectionGroup } from '@/features/dashboard/Integrations/ConnectionCards'
import '@/features/dashboard/PosAdmin/PosAdmin.css'

function Integrations() {
  const data = usePosResource(api.getConnections)
  const view = data.data
  const group = (kind) => view?.groups?.find((g) => g.kind === kind)

  return (
    <DashboardLayout pageClassName="pos-admin-page" activeNav="integrations">
      <div className="pa-head">
        <div>
          <p className="pa-kicker">System</p>
          <h1>Integrations</h1>
          <p className="pa-desc">
            Everything your restaurant is connected to, in one place: your POS, online payments, delivery apps, directories and
            messaging.
          </p>
        </div>
      </div>

      <PosResourceNote resource={data} what="integrations" />

      {view ? (
        <>
          <section className="pa-card">
            <div className="pa-card-head">
              <div>
                <h2>Point of sale</h2>
                <p className="pa-sub">Menu, orders, tables, staff and stock all come from your POS.</p>
              </div>
            </div>
            <div className="pa-combo-grid">
              <article className="pa-combo">
                <div className="pa-combo-top">
                  <div>
                    <h3>URY POS</h3>
                    <p className="pa-sub">{view.pos ? `${view.pos.restaurant} · ${view.pos.branch}` : 'Not connected yet.'}</p>
                  </div>
                  {view.pos ? (
                    <span className={`pa-pill${view.pos.status === 'active' && view.pos.verified ? '' : ' is-warn'}`}>
                      {view.pos.status === 'active' ? (view.pos.verified ? 'Connected' : 'Checking') : 'Off'}
                    </span>
                  ) : (
                    <span className="pa-pill is-muted">Not connected</span>
                  )}
                </div>
                {view.pos?.verifiedAt ? <p className="pa-sub">Last checked: {view.pos.verifiedAt}</p> : null}
                <p className="pa-sub">Set up and managed by IROAS. Contact support to change it.</p>
              </article>
            </div>
          </section>

          {group('payment_gateway') ? <ConnectionGroup group={group('payment_gateway')} onChange={data.replaceData} /> : null}

          {group('delivery') ? <ConnectionGroup group={group('delivery')} onChange={data.replaceData} /> : null}

          <section className="pa-card">
            <div className="pa-card-head">
              <div>
                <h2>How delivery orders reach your kitchen</h2>
                <p className="pa-sub">
                  1. Connect a partner and copy its webhook URL. 2. Give the URL to the partner (or their integration team). 3. Each new order
                  arrives in your POS as a pickup order named after the partner, and prints in the kitchen like any other order. Items are
                  matched by menu item code or exact name.
                </p>
              </div>
            </div>
            {view.deliveryOrders?.length ? (
              <div className="pa-table-wrap">
                <table className="pa-table">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Partner</th>
                      <th>Partner order</th>
                      <th>POS order</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.deliveryOrders.map((row) => (
                      <tr key={`${row.partner}-${row.orderId}`}>
                        <td>{row.at}</td>
                        <td>{row.partner}</td>
                        <td>{row.orderId}</td>
                        <td>{row.invoice || '—'}</td>
                        <td>
                          <span className={`pa-pill${row.status === 'placed' ? '' : row.status === 'failed' ? ' is-bad' : ' is-warn'}`}>{row.status}</span>
                          {row.error ? <small>{row.error}</small> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="pa-empty">No delivery orders yet.</p>
            )}
          </section>

          {group('directory') ? <ConnectionGroup group={group('directory')} onChange={data.replaceData} /> : null}

          <section className="pa-card">
            <div className="pa-card-head">
              <div>
                <h2>Messaging</h2>
                <p className="pa-sub">Booking confirmations, order updates and reminders to your guests.</p>
              </div>
            </div>
            <div className="pa-combo-grid">
              {[
                { name: 'Email', on: view.platform?.email, text: 'Booking and order emails to guests.' },
                { name: 'WhatsApp', on: view.platform?.whatsapp, text: 'Booking and order messages on WhatsApp.' },
              ].map((item) => (
                <article key={item.name} className="pa-combo">
                  <div className="pa-combo-top">
                    <div>
                      <h3>{item.name}</h3>
                      <p className="pa-sub">{item.text}</p>
                    </div>
                    <span className={`pa-pill${item.on ? '' : ' is-muted'}`}>{item.on ? 'Active' : 'Not set up'}</span>
                  </div>
                  <p className="pa-sub">Sent through the IROAS {item.name} service, so there is nothing to configure.</p>
                </article>
              ))}
            </div>
          </section>

          <p className="pa-sub">
            Payment methods at the counter (cash, card machine, EFT, SnapScan, Zapper) are set in{' '}
            <Link to={ROUTES.PAYMENT_METHODS} style={{ color: '#5e9124', fontWeight: 700 }}>
              Payment Methods
            </Link>
            .
          </p>
        </>
      ) : null}
    </DashboardLayout>
  )
}

export default Integrations
