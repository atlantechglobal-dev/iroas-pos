import { useEffect, useState } from 'react'
import { DashboardLayout } from '@/shared/ui/layout/DashboardLayout'
import { useToast } from '@/shared/ui/feedback/ToastProvider'
import { api } from '@/shared/lib/api'
import { useAuth } from '@/shared/hooks/useAuth'
import { isValidMobile } from '@/shared/utils/validation'
import '@/features/platform-admin/PlatformAdmin/PlatformAdmin.css'
import '@/features/platform-admin/PlatformAdmin/PlatformAdminExtra.css'

function PlatformStaff() {
  const toast = useToast()
  const me = useAuth().user
  const [busyId, setBusyId] = useState(null)
  const [staff, setStaff] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({ name: '', email: '', password: '', phone: '', role: 'admin' })
  const [phoneError, setPhoneError] = useState('')

  const load = () => {
    setLoading(true)
    api
      .adminStaff()
      .then(({ staff: rows }) => setStaff(rows || []))
      .catch((err) => {
        setStaff([])
        toast.error(err.message || 'Unable to load staff.')
      })
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
  }, [])

  const create = async (e) => {
    e.preventDefault()
    const phone = form.phone.trim()
    if (phone && !isValidMobile(phone)) {
      setPhoneError('Enter a valid phone number (8–15 digits). Letters are not allowed.')
      toast.error('Enter a valid phone number (8–15 digits).')
      return
    }
    setPhoneError('')
    setSaving(true)
    try {
      await api.adminCreateStaff(form)
      toast.success('Staff account created')
      setForm({ name: '', email: '', password: '', phone: '', role: 'admin' })
      setPhoneError('')
      load()
    } catch (err) {
      toast.error(err.message || 'Unable to create staff.')
    } finally {
      setSaving(false)
    }
  }

  const toggle = async (row) => {
    setBusyId(row.id)
    try {
      const { staff: rows } = await api.adminSetStaffDisabled(row.id, !row.disabled)
      setStaff(rows || [])
      toast.success(row.disabled ? `${row.name} can sign in again.` : `${row.name} can no longer sign in.`)
    } catch (err) {
      toast.error(err.message || 'Could not update this account.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <DashboardLayout
      pageClassName="platform-admin-page"
      activeNav="platform-staff"
      variant="admin"
      adminSubtitle="Platform staff"
    >
      <div className="page-header">
        <div>
          <div className="page-label">SYSTEM</div>
          <h1>Platform staff</h1>
          <p>People who can sign in to this IROAS console. Super admins can change everything; onboarding specialists can review and help customers.</p>
        </div>
      </div>

      <section className="tenants-card" style={{ marginBottom: 20, padding: 20 }}>
        <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Add a staff account</h2>
        <form
          onSubmit={create}
          className="pa-invite-form"
          style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}
        >
          <input
            required
            placeholder="Full name"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            style={{ height: 42, borderRadius: 12, border: '1px solid var(--border)', padding: '0 12px' }}
          />
          <input
            required
            type="email"
            placeholder="Email"
            value={form.email}
            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            style={{ height: 42, borderRadius: 12, border: '1px solid var(--border)', padding: '0 12px' }}
          />
          <input
            required
            type="password"
            minLength={8}
            placeholder="Temporary password (min 8)"
            value={form.password}
            onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
            style={{ height: 42, borderRadius: 12, border: '1px solid var(--border)', padding: '0 12px' }}
          />
          <div>
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="Phone (optional)"
              aria-invalid={phoneError ? 'true' : 'false'}
              aria-describedby={phoneError ? 'staff-phone-error' : undefined}
              value={form.phone}
              onChange={(e) => {
                setPhoneError('')
                setForm((f) => ({ ...f, phone: e.target.value }))
              }}
              style={{
                width: '100%',
                height: 42,
                borderRadius: 12,
                border: `1px solid ${phoneError ? '#d64545' : 'var(--border)'}`,
                padding: '0 12px',
                boxSizing: 'border-box',
              }}
            />
            {phoneError ? (
              <p id="staff-phone-error" style={{ margin: '6px 0 0', color: '#b42318', fontSize: 12 }}>
                {phoneError}
              </p>
            ) : null}
          </div>
          <select
            value={form.role}
            aria-label="Role"
            onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
            style={{ height: 42, borderRadius: 12, border: '1px solid var(--border)', padding: '0 12px', background: '#fff', font: 'inherit' }}
          >
            <option value="admin">Super Admin</option>
            <option value="specialist">Onboarding Specialist</option>
          </select>
          <p style={{ margin: 0, alignSelf: 'center', fontSize: 12.5, color: 'var(--muted)' }}>
            Share the temporary password privately. They can change it under Settings → Security after signing in.
          </p>
          <button className="new-tenant" type="submit" disabled={saving} style={{ gridColumn: '1 / -1', width: 'fit-content' }}>
            {saving ? 'Creating…' : 'Create account'}
          </button>
        </form>
      </section>

      <section className="tenants-card">
        <div className="card-header">
          <div>
            <h2>Staff accounts</h2>
            <span>{loading ? 'Loading…' : `${staff.length} accounts`}</span>
          </div>
        </div>
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>NAME</th>
                <th>EMAIL</th>
                <th>ROLE</th>
                <th>PHONE</th>
                <th>CREATED</th>
                <th>STATUS</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {staff.map((row) => (
                <tr key={row.id}>
                  <td>
                    <strong>{row.name}</strong>
                  </td>
                  <td>{row.email}</td>
                  <td>{row.role === 'specialist' ? 'Onboarding Specialist' : 'Super Admin'}</td>
                  <td>{row.phone || '—'}</td>
                  <td>
                    {row.createdAt
                      ? new Date(row.createdAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })
                      : '—'}
                  </td>
                  <td>
                    <span className={`status ${row.disabled ? 'suspended-status' : 'active-status'}`}>{row.disabled ? 'Off' : 'Active'}</span>
                  </td>
                  <td>
                    {row.id === me?.id ? (
                      <span style={{ fontSize: 12.5, color: 'var(--muted-2)' }}>You</span>
                    ) : (
                      <button type="button" className="impersonate" disabled={busyId === row.id} onClick={() => toggle(row)}>
                        {row.disabled ? 'Turn on' : 'Turn off'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </DashboardLayout>
  )
}

export default PlatformStaff
