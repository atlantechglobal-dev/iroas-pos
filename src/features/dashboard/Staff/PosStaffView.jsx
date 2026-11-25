import { useState } from 'react'
import { api } from '@/shared/lib/api'
import { HorizontalDragScroll } from '@/shared/ui/HorizontalDragScroll'
import { useConfirm } from '@/shared/ui/feedback/ConfirmDialog'
import { useToast } from '@/shared/ui/feedback/ToastProvider'

const STAFF_ROLES = ['URY Cashier', 'URY Captain', 'URY Manager']
const EMPTY_FORM = { firstName: '', lastName: '', userId: '', role: 'URY Cashier', enabled: true }

function StaffUserForm({ mode, initial, busy, error, onChange, onClose, onSubmit }) {
  const editing = mode === 'edit'
  return (
    <div className="staff-form-overlay" role="presentation" onClick={onClose}>
      <form
        className="staff-form"
        role="dialog"
        aria-labelledby="staff-form-title"
        onClick={(event) => event.stopPropagation()}
        onSubmit={onSubmit}
      >
        <header className="staff-form-head">
          <div>
            <p className="eyebrow">POS user</p>
            <h2 id="staff-form-title">{editing ? 'Edit user' : 'Add user'}</h2>
          </div>
          <button type="button" className="staff-form-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <label>
          First name
          <input value={initial.firstName} onChange={(event) => onChange({ firstName: event.target.value })} required />
        </label>
        <label>
          Last name
          <input value={initial.lastName} onChange={(event) => onChange({ lastName: event.target.value })} required />
        </label>
        <label>
          User ID
          <input
            type="text"
            autoComplete="off"
            value={initial.userId}
            placeholder="name@123"
            disabled={editing}
            onChange={(event) => onChange({ userId: event.target.value })}
            required
          />
        </label>
        <label>
          Roles / Access level
          <select value={initial.role} onChange={(event) => onChange({ role: event.target.value })}>
            {STAFF_ROLES.map((role) => (
              <option key={role} value={role}>
                {role}
              </option>
            ))}
          </select>
        </label>
        <label className="staff-form-check">
          <input
            type="checkbox"
            checked={initial.enabled}
            onChange={(event) => onChange({ enabled: event.target.checked })}
          />
          Enabled (active user)
        </label>
        {error ? <p className="staff-form-error">{error}</p> : null}
        <footer className="staff-form-actions">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : editing ? 'Save user' : 'Add user'}
          </button>
        </footer>
      </form>
    </div>
  )
}

function initials(name) {
  return (
    String(name || '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join('') || '?'
  )
}

function PosStaffView({ posStaff }) {
  const toast = useToast()
  const confirm = useConfirm()
  const [query, setQuery] = useState('')
  const [focus, setFocus] = useState('all')
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [deletingId, setDeletingId] = useState('')
  const [formError, setFormError] = useState('')
  const staff = posStaff.data?.staff || []
  const q = query.trim().toLowerCase()
  const filtered = staff.filter((p) => {
    if (focus === 'active' && !p.active) return false
    if (focus === 'pos' && !p.posAccess) return false
    return p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q)
  })
  const activeCount = staff.filter((p) => p.active).length
  const posCount = staff.filter((p) => p.posAccess).length

  const openAdd = () => {
    setFormError('')
    setForm({ mode: 'add', ...EMPTY_FORM })
  }

  const openEdit = async (member) => {
    if (!member.email) {
      toast.error('This team member has no user ID to edit.')
      return
    }
    setFormError('')
    setForm({
      mode: 'edit',
      firstName: member.name.split(/\s+/)[0] || '',
      lastName: member.name.split(/\s+/).slice(1).join(' '),
      userId: member.email,
      role: STAFF_ROLES.includes(member.role) ? member.role : 'URY Cashier',
      enabled: Boolean(member.active),
    })
    try {
      const res = await api.getPosStaffUser(member.email)
      const user = res?.data
      if (!user) return
      setForm({
        mode: 'edit',
        firstName: user.firstName || '',
        lastName: user.lastName || '',
        userId: user.userId || member.email,
        role: STAFF_ROLES.includes(user.role) ? user.role : 'URY Cashier',
        enabled: Boolean(user.enabled),
      })
    } catch (err) {
      setFormError(err?.message || 'Could not load this user from the POS.')
    }
  }

  const removeUser = async (member) => {
    if (!member.email) {
      toast.error('This team member has no user ID to delete.')
      return
    }
    const ok = await confirm({
      title: `Delete ${member.name}?`,
      message: 'They will be removed from this restaurant. If the POS still has bills or other records for them, the user is disabled instead of deleted.',
      confirmLabel: 'Delete user',
    })
    if (!ok) return
    setDeletingId(member.email)
    try {
      const res = await api.deletePosStaff(member.email)
      const outcome = res?.data?.outcome
      toast.success(
        outcome === 'disabled'
          ? `${member.name} was removed here and disabled, because the user is linked to other POS records.`
          : outcome === 'removed'
            ? `${member.name} was removed from this restaurant.`
            : `${member.name} was deleted.`,
      )
      posStaff.reload()
    } catch (err) {
      toast.error(err?.message || 'Could not delete this user.')
    } finally {
      setDeletingId('')
    }
  }

  const saveUser = async (event) => {
    event.preventDefault()
    if (!form) return
    setBusy(true)
    setFormError('')
    const payload = {
      firstName: form.firstName,
      lastName: form.lastName,
      userId: form.userId,
      role: form.role,
      enabled: form.enabled,
    }
    try {
      if (form.mode === 'edit') await api.updatePosStaff(form.userId, payload)
      else await api.createPosStaff(payload)
      toast.success(form.mode === 'edit' ? 'User updated in your POS.' : 'User added in your POS.')
      setForm(null)
      posStaff.reload()
    } catch (err) {
      setFormError(err?.message || 'Could not save this user.')
    } finally {
      setBusy(false)
    }
  }

  if (posStaff.status === 'loading') return <p className="empty-note">Loading staff…</p>
  if (posStaff.status === 'mapping_invalid') {
    return (
      <div className="card">
        <p className="empty-note">Your POS connection needs to be checked. Please contact IROAS support.</p>
      </div>
    )
  }
  if (posStaff.status === 'error') {
    return (
      <div className="card pos-staff-error">
        <p>Staff service is temporarily unavailable. Please try again.</p>
        <button type="button" className="btn btn-outline" onClick={posStaff.reload}>
          Retry
        </button>
      </div>
    )
  }

  return (
    <>
      <HorizontalDragScroll className="stat-cards">
        <button type="button" className={`stat-card${focus === 'all' ? ' is-on' : ''}`} onClick={() => setFocus('all')}>
          <span>Team members</span><strong>{staff.length}</strong>
        </button>
        <button type="button" className={`stat-card${focus === 'active' ? ' is-on' : ''}`} onClick={() => setFocus('active')}>
          <span>Active</span><strong>{activeCount}</strong>
        </button>
        <button type="button" className={`stat-card${focus === 'pos' ? ' is-on' : ''}`} onClick={() => setFocus('pos')}>
          <span>POS access</span><strong>{posCount}</strong>
        </button>
        <div className="stat-card">
          <span>Branch</span><strong className="pos-branch">{posStaff.data?.branch || '—'}</strong>
        </div>
      </HorizontalDragScroll>

      <div className="card directory-card">
        <div className="directory-head">
          <div>
            <h2>
              <span className="pos-live-dot" /> POS team
            </h2>
            <span className="muted-note">
              {filtered.length} of {staff.length} shown · managed in your POS
            </span>
          </div>
          <div className="pos-staff-tools">
            <input className="directory-search" type="text" placeholder="Search staff..." value={query} onChange={(e) => setQuery(e.target.value)} />
            <button type="button" className="btn btn-outline" onClick={posStaff.reload}>Refresh</button>
            <button type="button" className="btn btn-primary" onClick={openAdd}>Add user</button>
          </div>
        </div>

        <ul className="staff-list">
          {filtered.map((p) => (
            <li key={p.id}>
              <span className="staff-avatar">{initials(p.name)}</span>
              <div className="staff-main">
                <strong>{p.name}</strong>
                <p>{[p.designation, p.department, p.email].filter(Boolean).join(' · ') || '—'}</p>
              </div>
              <div className="staff-hours">{p.joinedOn ? `Joined ${p.joinedOn}` : ''}</div>
              <div className="staff-hours">{p.room ? `Room · ${p.room}` : ''}</div>
              <div className="staff-actions">
                {p.role ? <span className="pos-access-pill">{p.role}</span> : null}
                {p.posAccess ? <span className="pos-access-pill">POS access</span> : <span className="pos-access-pill is-none">No POS access</span>}
                <div className="staff-status">
                  <span className={`status-dot ${p.active ? 'green' : 'gray'}`} />
                  {p.active ? 'Active' : p.employeeStatus || 'Inactive'}
                </div>
                <div className="staff-row-buttons">
                  <button type="button" className="btn btn-outline staff-edit" onClick={() => openEdit(p)} disabled={deletingId === p.email}>
                    Edit
                  </button>
                  <button type="button" className="btn btn-outline staff-delete" onClick={() => removeUser(p)} disabled={deletingId === p.email}>
                    {deletingId === p.email ? 'Deleting…' : 'Delete'}
                  </button>
                </div>
              </div>
            </li>
          ))}
          {staff.length === 0 && <p className="empty-note">No staff are assigned to your branch in the POS yet.</p>}
          {staff.length > 0 && filtered.length === 0 && <p className="empty-note">No staff match your search.</p>}
        </ul>
      </div>
      {form ? (
        <StaffUserForm
          mode={form.mode}
          initial={form}
          busy={busy}
          error={formError}
          onChange={(patch) => setForm((current) => (current ? { ...current, ...patch } : current))}
          onClose={() => {
            if (!busy) setForm(null)
          }}
          onSubmit={saveUser}
        />
      ) : null}
    </>
  )
}

export default PosStaffView
