import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { DashboardLayout } from '@/shared/ui/layout/DashboardLayout'
import { useToast } from '@/shared/ui/feedback/ToastProvider'
import { usePosResource } from '@/shared/hooks/usePosResource'
import { api } from '@/shared/lib/api'
import { ROUTES } from '@/shared/constants/routes'
import { Modal, PosResourceNote } from '@/features/dashboard/PosAdmin/posAdminShared'
import { getSelectedBranch, setSelectedBranch } from '@/shared/storage/authStorage'
import { refreshBranchCache } from '@/shared/ui/layout/Sidebar'
import '@/features/dashboard/PosAdmin/PosAdmin.css'

const ADDRESS_FIELDS = [
  ['address_line1', 'Street address', true],
  ['address_line2', 'Suburb / area', true],
  ['city', 'City'],
  ['state', 'Province'],
  ['pincode', 'Postal code'],
  ['country', 'Country'],
  ['phone', 'Phone'],
  ['email_id', 'Email'],
]

function formFrom(data) {
  return { taxId: data?.taxId || '', address: { ...(data?.address || {}) } }
}

function AddBranchModal({ onClose, onCreated }) {
  const toast = useToast()
  const [form, setForm] = useState({ name: '', taxId: '', copyMenu: true, address: { address_line1: '', city: '', state: '', pincode: '', phone: '' } })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const setAddress = (patch) => setForm((f) => ({ ...f, address: { ...f.address, ...patch } }))

  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await api.createPosBranch(form)
      toast.success(`${form.name.trim()} is ready in your POS.`)
      onCreated(res?.data?.branches || [], form.name.trim())
    } catch (err) {
      setError(err?.message || 'Could not create the branch.')
      setBusy(false)
    }
  }

  return (
    <Modal
      wide
      title="Add a branch"
      subtitle="We set the new branch up in your POS by copying this branch: menu and prices, payment methods, kitchen, opening hours and discount settings. It gets its own stock, tables and staff."
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <footer>
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="is-primary" disabled={busy || form.name.trim().length < 2}>
            {busy ? 'Creating branch… this takes a few seconds' : 'Create branch'}
          </button>
        </footer>
      }
    >
      <div className="pa-grid-2">
        <label>
          Branch name
          <input autoFocus maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Sandton" />
        </label>
        <label>
          VAT number (optional)
          <input maxLength={40} value={form.taxId} onChange={(e) => setForm({ ...form, taxId: e.target.value })} />
        </label>
        <label style={{ gridColumn: '1 / -1' }}>
          Street address
          <input value={form.address.address_line1} onChange={(e) => setAddress({ address_line1: e.target.value })} />
        </label>
        <label>
          City
          <input value={form.address.city} onChange={(e) => setAddress({ city: e.target.value })} />
        </label>
        <label>
          Province
          <input value={form.address.state} onChange={(e) => setAddress({ state: e.target.value })} />
        </label>
        <label>
          Postal code
          <input value={form.address.pincode} onChange={(e) => setAddress({ pincode: e.target.value })} />
        </label>
        <label>
          Phone
          <input type="tel" value={form.address.phone} onChange={(e) => setAddress({ phone: e.target.value })} />
        </label>
      </div>
      <label style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <input type="checkbox" checked={form.copyMenu} onChange={(e) => setForm({ ...form, copyMenu: e.target.checked })} style={{ height: 18, width: 18 }} />
        Copy this branch&apos;s menu and prices
      </label>
      {error ? <p className="pa-error">{error}</p> : null}
    </Modal>
  )
}

function BranchList() {
  const [branches, setBranches] = useState(null)
  const [adding, setAdding] = useState(false)
  const [created, setCreated] = useState('')
  const selected = getSelectedBranch()

  useEffect(() => {
    api
      .getPosBranches()
      .then((res) => setBranches(res?.data?.branches || []))
      .catch(() => setBranches([]))
  }, [])

  if (!branches?.length) return null
  const switchTo = (key) => {
    setSelectedBranch(key)
    window.location.reload()
  }

  return (
    <section className="pa-card">
      <div className="pa-card-head">
        <div>
          <h2>Your branches</h2>
          <p className="pa-sub">Each branch has its own menu, stock, tables, staff and shifts. Switch branch from the sidebar or here.</p>
        </div>
        <button type="button" className="pa-btn is-primary" onClick={() => setAdding(true)}>
          + Add branch
        </button>
      </div>
      {created ? (
        <p className="pa-note">
          {created} is ready. Switch to it to add tables and staff, and receive its first stock.
        </p>
      ) : null}
      <div className="pa-combo-grid">
        {branches.map((b) => (
          <article key={b.key} className="pa-combo">
            <div className="pa-combo-top">
              <div>
                <h3>{b.label}</h3>
                <p className="pa-sub">{b.restaurant}</p>
              </div>
              {b.key === selected ? <span className="pa-pill">Viewing</span> : b.primary ? <span className="pa-pill is-muted">Main</span> : null}
            </div>
            <div className="pa-combo-foot">
              <div className="pa-row-actions">
                <button type="button" className="pa-btn is-small" disabled={b.key === selected} onClick={() => switchTo(b.key)}>
                  {b.key === selected ? 'Current branch' : 'Switch to this branch'}
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
      {adding ? (
        <AddBranchModal
          onClose={() => setAdding(false)}
          onCreated={(next, name) => {
            setBranches(next)
            refreshBranchCache(next)
            setCreated(name)
            setAdding(false)
          }}
        />
      ) : null}
    </section>
  )
}

function Branch() {
  const toast = useToast()
  const branch = usePosResource(api.getPosBranch)
  const data = branch.data
  const [form, setForm] = useState(() => formFrom(null))
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (data) setForm(formFrom(data))
  }, [data])

  const dirty = data ? JSON.stringify(form) !== JSON.stringify(formFrom(data)) : false

  const save = async (event) => {
    event.preventDefault()
    setBusy(true)
    try {
      const addressChanged = JSON.stringify(form.address) !== JSON.stringify(formFrom(data).address)
      const res = await api.updatePosBranch(addressChanged ? form : { taxId: form.taxId })
      branch.replaceData(res?.data)
      toast.success('Branch details saved to the POS.')
    } catch (err) {
      toast.error(err?.message || 'Could not save branch details.')
    } finally {
      setBusy(false)
    }
  }

  const counts = data?.counts || {}
  const short = (name) => String(name || '').replace(/\s+-\s+[A-Z0-9]{1,6}$/, '')

  return (
    <DashboardLayout pageClassName="pos-admin-page" activeNav="branch">
      <div className="pa-head">
        <div>
          <p className="pa-kicker">POS management</p>
          <h1>Branch</h1>
          <p className="pa-desc">How your branch is set up in the POS: its menu, tables, team, stock, and the details printed on bills.</p>
        </div>
      </div>

      <PosResourceNote resource={branch} what="branch details" />

      {data ? <BranchList /> : null}

      {data ? (
        <>
          <div className="pa-tiles">
            <Link to={ROUTES.TABLES} className="pa-tile">
              <small>Tables</small>
              <strong>{counts.tables ?? 0}</strong>
            </Link>
            <Link to={ROUTES.STAFF} className="pa-tile">
              <small>Staff</small>
              <strong>{counts.staff ?? 0}</strong>
            </Link>
            <Link to={ROUTES.MENU} className="pa-tile">
              <small>Menus</small>
              <strong>{counts.menus ?? 0}</strong>
            </Link>
            <Link to={ROUTES.PAYMENT_METHODS} className="pa-tile">
              <small>Payment methods</small>
              <strong>{counts.paymentModes ?? 0}</strong>
            </Link>
          </div>

          <section className="pa-card">
            <div className="pa-card-head">
              <div>
                <h2>{data.branch}</h2>
                <p className="pa-sub">Set up by IROAS when your POS was connected.</p>
              </div>
              <span className="pa-pill">Active</span>
            </div>
            <dl className="pa-facts">
              <div>
                <dt>Company</dt>
                <dd>{data.company || '—'}</dd>
              </div>
              <div>
                <dt>Restaurant</dt>
                <dd>{data.restaurant}</dd>
              </div>
              <div>
                <dt>POS profile</dt>
                <dd>{data.posProfile}</dd>
              </div>
              <div>
                <dt>Active menu</dt>
                <dd>{data.activeMenu || '—'}</dd>
              </div>
              <div>
                <dt>Sells stock from</dt>
                <dd>{short(data.warehouse) || '—'}</dd>
              </div>
              <div>
                <dt>Currency</dt>
                <dd>{data.currency || '—'}</dd>
              </div>
              <div>
                <dt>Default room</dt>
                <dd>{data.defaultRoom || '—'}</dd>
              </div>
              <div>
                <dt>Bill number prefix</dt>
                <dd>{data.invoicePrefix || '—'}</dd>
              </div>
            </dl>
          </section>

          <form className="pa-card" onSubmit={save}>
            <div className="pa-card-head">
              <div>
                <h2>Branch details</h2>
                <p className="pa-sub">Saved on the POS restaurant record and used on bills.</p>
              </div>
            </div>
            <div className="pa-form-grid">
              <label>
                VAT number
                <input maxLength={40} value={form.taxId} onChange={(e) => setForm({ ...form, taxId: e.target.value })} placeholder="e.g. 4123456789" />
              </label>
              <span />
              {ADDRESS_FIELDS.map(([field, label, wide]) => (
                <label key={field} className={wide ? 'is-wide' : ''}>
                  {label}
                  <input
                    type={field === 'email_id' ? 'email' : field === 'phone' ? 'tel' : 'text'}
                    maxLength={field === 'email_id' ? 140 : 200}
                    value={form.address[field] || ''}
                    onChange={(e) => setForm({ ...form, address: { ...form.address, [field]: e.target.value } })}
                  />
                </label>
              ))}
            </div>
            <div className="pa-savebar">
              <span>{dirty ? 'You have unsaved changes.' : 'Saved.'}</span>
              <button type="button" className="pa-btn" disabled={!dirty || busy} onClick={() => setForm(formFrom(data))}>
                Reset
              </button>
              <button type="submit" className="pa-btn is-primary" disabled={!dirty || busy}>
                {busy ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        </>
      ) : null}
    </DashboardLayout>
  )
}

export default Branch
