import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { DashboardLayout } from '@/shared/ui/layout/DashboardLayout'
import { useToast } from '@/shared/ui/feedback/ToastProvider'
import { useConfirm } from '@/shared/ui/feedback/ConfirmDialog'
import { api } from '@/shared/lib/api'
import { authApi } from '@/shared/api/authApi'
import { env } from '@/shared/config/env'
import { getStoredUser, getToken, setSession } from '@/shared/storage/authStorage'
import { Modal, money } from '@/features/dashboard/PosAdmin/posAdminShared'
import '@/features/dashboard/PosAdmin/PosAdmin.css'

function SettingsShell({ title, desc, children }) {
  return (
    <DashboardLayout pageClassName="pos-admin-page" activeNav="settings">
      <div className="pa-head">
        <div>
          <p className="pa-kicker">
            <Link to="/settings" style={{ color: 'inherit', textDecoration: 'none' }}>
              ← Settings
            </Link>
          </p>
          <h1>{title}</h1>
          <p className="pa-desc">{desc}</p>
        </div>
      </div>
      {children}
    </DashboardLayout>
  )
}

function useLoad(fetcher) {
  const [state, setState] = useState({ status: 'loading', data: null, error: '' })
  const load = useCallback(() => {
    setState((s) => ({ ...s, status: s.data ? 'ready' : 'loading' }))
    fetcher()
      .then((res) => setState({ status: 'ready', data: res?.data ?? res, error: '' }))
      .catch((err) => setState({ status: 'error', data: null, error: err?.message || 'Could not load.' }))
  }, [fetcher])
  useEffect(() => load(), [load])
  return { ...state, reload: load, set: (data) => setState({ status: 'ready', data, error: '' }) }
}

function LoadNote({ state, what }) {
  if (state.status === 'loading') return <p className="pa-note">Loading {what}…</p>
  if (state.status === 'error') return <p className="pa-note is-error">{state.error}</p>
  return null
}

const when = (v) => (v ? new Date(String(v).includes('T') ? v : `${v.replace(' ', 'T')}Z`).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' }) : '—')

async function download(path, filename) {
  const res = await fetch(`${env.apiBaseUrl}${path}`, { headers: { Authorization: `Bearer ${getToken()}` } })
  if (!res.ok) throw new Error('Download failed. Please try again.')
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

/* ---------------- Security ---------------- */

function deviceLabel(ua = '') {
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : ''
  return [browser, os].filter(Boolean).join(' on ')
}

const METHOD_LABEL = { password: 'Password', google: 'Google', code: 'Email code', invite: 'Invite accepted' }

export function SettingsSecurity() {
  const toast = useToast()
  const confirm = useConfirm()
  const sec = useLoad(authApi.security)
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '', confirm: '' })
  const [busy, setBusy] = useState(false)
  const [twoFactorModal, setTwoFactorModal] = useState(null)
  const [password, setPassword] = useState('')
  const data = sec.data

  const keepSession = (token) => {
    if (token) setSession(token, getStoredUser())
  }

  const changePassword = async (event) => {
    event.preventDefault()
    if (pw.newPassword !== pw.confirm) {
      toast.error('The new passwords do not match.')
      return
    }
    setBusy(true)
    try {
      const res = await authApi.changePassword({ currentPassword: pw.currentPassword, newPassword: pw.newPassword })
      keepSession(res.token)
      setPw({ currentPassword: '', newPassword: '', confirm: '' })
      toast.success('Password changed. You were signed out on your other devices.')
      sec.reload()
    } catch (err) {
      toast.error(err?.message || 'Could not change the password.')
    } finally {
      setBusy(false)
    }
  }

  const signOutOthers = async () => {
    const ok = await confirm({ title: 'Sign out everywhere else?', message: 'Every other browser and phone signed in to your account will have to sign in again. You stay signed in here.', confirmLabel: 'Sign out others', tone: 'primary' })
    if (!ok) return
    try {
      const res = await authApi.signOutEverywhere()
      keepSession(res.token)
      toast.success('Signed out of all other devices.')
      sec.reload()
    } catch (err) {
      toast.error(err?.message || 'Could not sign out other devices.')
    }
  }

  const saveTwoFactor = async () => {
    setBusy(true)
    try {
      const res = await authApi.setTwoFactor({ enabled: twoFactorModal === 'on', password })
      sec.set(res)
      toast.success(twoFactorModal === 'on' ? 'Two-step sign-in is on. You will get a code by email when you sign in.' : 'Two-step sign-in is off.')
      setTwoFactorModal(null)
      setPassword('')
    } catch (err) {
      toast.error(err?.message || 'Could not change two-step sign-in.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingsShell title="Security" desc="Keep your account safe: change your password, turn on two-step sign-in, and see where your account was used.">
      <LoadNote state={sec} what="security settings" />
      {data ? (
        <>
          <form className="pa-card" onSubmit={changePassword}>
            <div className="pa-card-head">
              <div>
                <h2>Password</h2>
                <p className="pa-sub">Last changed: {data.passwordChangedAt ? when(data.passwordChangedAt) : 'never'}. Use at least 8 characters with letters and a number.</p>
              </div>
            </div>
            <div className="pa-form-grid">
              <label className="is-wide">
                Current password
                <input type="password" autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} required />
              </label>
              <label>
                New password
                <input type="password" autoComplete="new-password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} required />
              </label>
              <label>
                Repeat new password
                <input type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} required />
              </label>
            </div>
            <div className="pa-savebar">
              <span />
              <button type="submit" className="pa-btn is-primary" disabled={busy || !pw.currentPassword || !pw.newPassword}>
                {busy ? 'Saving…' : 'Change password'}
              </button>
            </div>
          </form>

          <section className="pa-card">
            <div className="pa-setting">
              <div>
                <h2>Two-step sign-in</h2>
                <p className="pa-sub">
                  {data.twoFactor
                    ? `On. After your password we email a 6-digit code to ${data.email}.`
                    : 'Off. Turn it on so a stolen password alone cannot open your account.'}
                </p>
              </div>
              <button type="button" className="pa-switch" role="switch" aria-checked={data.twoFactor} aria-label="Two-step sign-in" onClick={() => setTwoFactorModal(data.twoFactor ? 'off' : 'on')} />
            </div>
          </section>

          <section className="pa-card">
            <div className="pa-card-head">
              <div>
                <h2>Sign-in history</h2>
                <p className="pa-sub">The last 20 times someone signed in to your account, or tried to.</p>
              </div>
              <button type="button" className="pa-btn" onClick={signOutOthers}>
                Sign out of other devices
              </button>
            </div>
            {data.logins.length ? (
              <div className="pa-table-wrap">
                <table className="pa-table">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Device</th>
                      <th>Method</th>
                      <th>IP address</th>
                      <th>Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.logins.map((l, i) => (
                      <tr key={i}>
                        <td>{when(l.created_at)}</td>
                        <td>{deviceLabel(l.user_agent)}</td>
                        <td>{METHOD_LABEL[l.method] || l.method}</td>
                        <td>{l.ip || '—'}</td>
                        <td>
                          <span className={`pa-pill${l.success ? '' : ' is-bad'}`}>{l.success ? (l.reason === 'code_sent' ? 'Code sent' : 'Signed in') : 'Failed'}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="pa-empty">No sign-ins recorded yet.</p>
            )}
          </section>
        </>
      ) : null}
      {twoFactorModal ? (
        <Modal
          title={twoFactorModal === 'on' ? 'Turn on two-step sign-in' : 'Turn off two-step sign-in'}
          subtitle="Confirm with your password."
          busy={busy}
          onClose={() => setTwoFactorModal(null)}
          onSubmit={saveTwoFactor}
          footer={
            <footer>
              <button type="button" disabled={busy} onClick={() => setTwoFactorModal(null)}>
                Cancel
              </button>
              <button type="submit" className="is-primary" disabled={busy || !password}>
                {busy ? 'Saving…' : 'Confirm'}
              </button>
            </footer>
          }
        >
          <label>
            Password
            <input type="password" autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
        </Modal>
      ) : null}
    </SettingsShell>
  )
}

/* ---------------- Users & permissions ---------------- */

const ROLE_INFO = {
  owner: { label: 'Owner', text: 'Full access, including team, billing and integrations.' },
  manager: { label: 'Manager', text: 'Runs the restaurant: menu, orders, stock, staff, bookings. Cannot change team, billing, branches or integration keys.' },
  accountant: { label: 'Accountant', text: 'Read-only: sees sales, payments, stock and reports, and downloads exports.' },
}

export function SettingsUsers() {
  const toast = useToast()
  const confirm = useConfirm()
  const team = useLoad(api.getTeam)
  const [inviting, setInviting] = useState(false)
  const [form, setForm] = useState({ name: '', email: '', role: 'manager' })
  const [busy, setBusy] = useState(false)
  const [lastLink, setLastLink] = useState(null)

  const afterInvite = (res, name) => {
    team.set(res?.data)
    const invite = res?.data?.invite
    setLastLink(invite?.emailed ? null : invite?.link || null)
    toast.success(invite?.emailed ? `Invite emailed to ${name}.` : `Invite created. Email could not be sent, so copy the link below and send it to ${name}.`)
  }

  const invite = async () => {
    setBusy(true)
    try {
      const res = await api.inviteTeamMember(form)
      afterInvite(res, form.name)
      setInviting(false)
      setForm({ name: '', email: '', role: 'manager' })
    } catch (err) {
      toast.error(err?.message || 'Could not send the invite.')
    } finally {
      setBusy(false)
    }
  }

  const act = async (fn, success) => {
    try {
      const res = await fn()
      if (res?.data?.invite) afterInvite(res, 'them')
      else {
        team.set(res?.data)
        toast.success(success)
      }
    } catch (err) {
      toast.error(err?.message || 'Could not update the team.')
    }
  }

  const remove = async (m) => {
    const ok = await confirm({ title: `Remove ${m.name}?`, message: 'They lose access to your panel straight away.', confirmLabel: 'Remove' })
    if (ok) act(() => api.removeTeamMember(m.id), `${m.name} removed.`)
  }

  const data = team.data
  return (
    <SettingsShell title="Users & permissions" desc="Invite managers and accountants to your panel. Each person signs in with their own email and password.">
      <LoadNote state={team} what="your team" />
      {data ? (
        <>
          <section className="pa-card">
            <div className="pa-card-head">
              <div>
                <h2>Team</h2>
                <p className="pa-sub">POS staff (cashiers, waiters) are managed in Staff. This list is for people who use this panel.</p>
              </div>
              <button type="button" className="pa-btn is-primary" onClick={() => setInviting(true)}>
                + Invite person
              </button>
            </div>
            {lastLink ? (
              <p className="pa-note">
                Invite link (works for 7 days): <code style={{ wordBreak: 'break-all' }}>{lastLink}</code>{' '}
                <button type="button" className="pa-btn is-small" onClick={() => navigator.clipboard?.writeText(lastLink).then(() => toast.success('Link copied.'))}>
                  Copy
                </button>
              </p>
            ) : null}
            <div className="pa-table-wrap">
              <table className="pa-table">
                <thead>
                  <tr>
                    <th>Person</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Last sign-in</th>
                    <th className="num" />
                  </tr>
                </thead>
                <tbody>
                  {data.owner ? (
                    <tr>
                      <td>
                        <strong>{data.owner.name}</strong>
                        <small>{data.owner.email}</small>
                      </td>
                      <td>Owner</td>
                      <td>
                        <span className="pa-pill">Active</span>
                      </td>
                      <td>—</td>
                      <td />
                    </tr>
                  ) : null}
                  {data.members.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <strong>{m.name}</strong>
                        <small>{m.email}</small>
                      </td>
                      <td>
                        <select value={m.role} onChange={(e) => act(() => api.updateTeamMember(m.id, { role: e.target.value }), 'Role updated.')} style={{ height: 34, borderRadius: 10, border: '1px solid #ece8df', padding: '0 8px', font: 'inherit' }}>
                          {data.roles.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_INFO[r].label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <span className={`pa-pill${m.status === 'active' ? '' : m.status === 'disabled' ? ' is-muted' : ' is-warn'}`}>
                          {m.status === 'invited' ? 'Invite sent' : m.status === 'expired' ? 'Invite expired' : m.status === 'disabled' ? 'Paused' : 'Active'}
                        </span>
                      </td>
                      <td>{m.lastSignIn ? when(m.lastSignIn) : '—'}</td>
                      <td>
                        <div className="pa-row-actions">
                          {m.status === 'invited' || m.status === 'expired' ? (
                            <button type="button" className="pa-btn is-small" onClick={() => act(() => api.resendTeamInvite(m.id), 'Invite sent again.')}>
                              Resend
                            </button>
                          ) : (
                            <button type="button" className="pa-btn is-small" onClick={() => act(() => api.updateTeamMember(m.id, { status: m.status === 'disabled' ? 'active' : 'disabled' }), m.status === 'disabled' ? 'Access restored.' : 'Access paused.')}>
                              {m.status === 'disabled' ? 'Restore' : 'Pause'}
                            </button>
                          )}
                          <button type="button" className="pa-btn is-small is-danger" onClick={() => remove(m)}>
                            Remove
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!data.members.length ? <p className="pa-empty">No one else has access yet. Invite a manager or your accountant.</p> : null}
          </section>
          <section className="pa-card">
            <h2>What each role can do</h2>
            <div className="pa-combo-grid" style={{ marginTop: 12 }}>
              {Object.entries(ROLE_INFO).map(([key, r]) => (
                <article key={key} className="pa-combo">
                  <h3>{r.label}</h3>
                  <p className="pa-sub">{r.text}</p>
                </article>
              ))}
            </div>
          </section>
        </>
      ) : null}
      {inviting ? (
        <Modal
          title="Invite a person"
          subtitle="They get an email with a link to set their password."
          busy={busy}
          onClose={() => setInviting(false)}
          onSubmit={invite}
          footer={
            <footer>
              <button type="button" disabled={busy} onClick={() => setInviting(false)}>
                Cancel
              </button>
              <button type="submit" className="is-primary" disabled={busy || !form.name.trim() || !form.email.trim()}>
                {busy ? 'Sending…' : 'Send invite'}
              </button>
            </footer>
          }
        >
          <label>
            Name
            <input autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label>
            Email
            <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </label>
          <label>
            Role
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="manager">Manager</option>
              <option value="accountant">Accountant (read-only)</option>
            </select>
          </label>
          <p className="pa-hint">{ROLE_INFO[form.role].text}</p>
        </Modal>
      ) : null}
    </SettingsShell>
  )
}

/* ---------------- Billing ---------------- */

export function SettingsBilling() {
  const toast = useToast()
  const billing = useLoad(api.getBilling)
  const [choosing, setChoosing] = useState(false)
  const [planId, setPlanId] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const data = billing.data

  const openInvoice = async (id) => {
    try {
      const res = await fetch(`${env.apiBaseUrl}/restaurant/billing/invoice/${id}`, { headers: { Authorization: `Bearer ${getToken()}` } })
      if (!res.ok) throw new Error('Could not open the invoice.')
      const html = await res.text()
      const w = window.open('', '_blank')
      if (!w) throw new Error('Allow pop-ups to open the invoice.')
      w.document.write(html)
      w.document.close()
    } catch (err) {
      toast.error(err.message)
    }
  }

  const submit = async () => {
    setBusy(true)
    try {
      const res = await api.requestPlanChange({ planId, note })
      billing.set(res?.data)
      setChoosing(false)
      toast.success('Request sent. IROAS will contact you to confirm the change.')
    } catch (err) {
      toast.error(err?.message || 'Could not send the request.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingsShell title="Billing & plan" desc="Your IROAS plan, what you have paid, and your invoices.">
      <LoadNote state={billing} what="billing" />
      {data ? (
        <>
          <section className="pa-card">
            <div className="pa-card-head">
              <div>
                <h2>{data.plan.name} plan</h2>
                <p className="pa-sub">
                  {[data.plan.priceZar ? money(data.plan.priceZar) : '', data.plan.billing, data.liveSince ? `Live since ${when(data.liveSince)}` : ''].filter(Boolean).join(' · ')}
                </p>
              </div>
              <button type="button" className="pa-btn" onClick={() => { setPlanId(data.plan.id); setChoosing(true) }}>
                Change plan
              </button>
            </div>
            {data.planRequest ? (
              <p className="pa-note">
                You asked to move to <strong>{data.planRequest.planName}</strong> on {when(data.planRequest.requestedAt)}. IROAS will contact you to confirm.
              </p>
            ) : null}
            {data.plan.features?.length ? (
              <ul style={{ margin: 0, paddingLeft: 18, color: '#6f6d68', fontSize: 13.5, lineHeight: 1.8 }}>
                {data.plan.features.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            ) : null}
          </section>
          <section className="pa-card">
            <h2>Payments & invoices</h2>
            {data.payments.length ? (
              <div className="pa-table-wrap" style={{ marginTop: 12 }}>
                <table className="pa-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Description</th>
                      <th>Reference</th>
                      <th>Status</th>
                      <th className="num">Amount</th>
                      <th className="num" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.payments.map((p) => (
                      <tr key={p.id}>
                        <td>{p.date ? when(p.date) : '—'}</td>
                        <td>{p.description}</td>
                        <td>{p.reference || '—'}</td>
                        <td>
                          <span className={`pa-pill${p.status === 'paid' ? '' : p.status === 'pending' ? ' is-warn' : ' is-muted'}`}>{p.status}</span>
                        </td>
                        <td className="num">{money(p.amount)}</td>
                        <td className="num">
                          {p.invoice ? (
                            <button type="button" className="pa-btn is-small" onClick={() => openInvoice(p.id)}>
                              Invoice
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="pa-empty">No payments yet.</p>
            )}
          </section>
        </>
      ) : null}
      {choosing && data ? (
        <Modal
          wide
          title="Change plan"
          subtitle="Choose the plan you want. IROAS confirms the change and the price with you before anything is charged."
          busy={busy}
          onClose={() => setChoosing(false)}
          onSubmit={submit}
          footer={
            <footer>
              <button type="button" disabled={busy} onClick={() => setChoosing(false)}>
                Cancel
              </button>
              <button type="submit" className="is-primary" disabled={busy || !planId || planId === data.plan.id}>
                {busy ? 'Sending…' : 'Request change'}
              </button>
            </footer>
          }
        >
          <div className="pa-combo-grid" style={{ marginBottom: 12 }}>
            {data.plans.map((p) => (
              <button key={p.id} type="button" className="pa-combo" onClick={() => setPlanId(p.id)} style={{ textAlign: 'left', cursor: 'pointer', borderColor: planId === p.id ? '#8bc53f' : undefined, boxShadow: planId === p.id ? '0 0 0 2px #eaf5db' : undefined }}>
                <h3>{p.name}</h3>
                <strong>{money(p.priceZar)}</strong>
                <span className="pa-sub">{p.tagline || p.billing}</span>
                {p.id === data.plan.id ? <span className="pa-pill">Current</span> : null}
              </button>
            ))}
          </div>
          <label>
            Note (optional)
            <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Anything we should know" />
          </label>
        </Modal>
      ) : null}
    </SettingsShell>
  )
}

/* ---------------- Backup & export ---------------- */

export function SettingsBackup() {
  const toast = useToast()
  const info = useLoad(api.getDataExport)
  const data = info.data
  const get = (path, name) => download(path, name).catch((err) => toast.error(err.message))

  return (
    <SettingsShell title="Backup & export" desc="Download your restaurant’s data whenever you like, and see how it is backed up.">
      <LoadNote state={info} what="your data" />
      {data ? (
        <>
          <div className="pa-tiles">
            <div className="pa-tile">
              <small>Last IROAS backup</small>
              <strong style={{ fontSize: 17 }}>{data.backup.last ? when(data.backup.last) : 'Tonight'}</strong>
            </div>
            <div className="pa-tile">
              <small>Backups kept</small>
              <strong>{data.backup.keepDays} days</strong>
            </div>
            <div className="pa-tile">
              <small>POS data</small>
              <strong style={{ fontSize: 17 }}>Backed up by the POS server</strong>
            </div>
          </div>
          <section className="pa-card">
            <div className="pa-card-head">
              <div>
                <h2>Download your data</h2>
                <p className="pa-sub">CSV files open in Excel or Google Sheets. The full export is one JSON file with everything, without passwords or keys.</p>
              </div>
              <button type="button" className="pa-btn is-primary" onClick={() => get('/restaurant/data-export/full.json', 'iroas-export.json')}>
                Download everything
              </button>
            </div>
            <div className="pa-table-wrap">
              <table className="pa-table">
                <thead>
                  <tr>
                    <th>Data</th>
                    <th className="num">Rows</th>
                    <th className="num" />
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(data.datasets).map(([key, d]) => (
                    <tr key={key}>
                      <td>{d.label}</td>
                      <td className="num">{d.rows}</td>
                      <td className="num">
                        <button type="button" className="pa-btn is-small" disabled={!d.rows} onClick={() => get(`/restaurant/data-export/${key}.csv`, `iroas-${key}.csv`)}>
                          Download CSV
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="pa-sub" style={{ marginTop: 12 }}>
              Menu, orders, stock and staff live in your POS; export them from the Menu, Inventory and Payments pages.
            </p>
          </section>
        </>
      ) : null}
    </SettingsShell>
  )
}

/* ---------------- Audit logs ---------------- */

export function SettingsAudit() {
  const toast = useToast()
  const [area, setArea] = useState('')
  const [q, setQ] = useState('')
  const fetcher = useCallback(() => api.getAudit({ area, q }), [area, q])
  const log = useLoad(fetcher)
  const data = log.data

  return (
    <SettingsShell title="Audit logs" desc="Every change made in this panel: who did it, what changed, and when.">
      <section className="pa-card">
        <div className="pa-toolbar">
          <input type="search" placeholder="Search changes or people" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search audit log" />
          <select value={area} onChange={(e) => setArea(e.target.value)} aria-label="Area">
            <option value="">All areas</option>
            {(data?.areas || []).map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
          <button type="button" className="pa-btn" onClick={() => download('/restaurant/data-export/audit.csv', 'iroas-audit.csv').catch((err) => toast.error(err.message))}>
            Download CSV
          </button>
        </div>
        <LoadNote state={log} what="the audit log" />
        {data ? (
          data.entries.length ? (
            <div className="pa-table-wrap">
              <table className="pa-table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Who</th>
                    <th>Area</th>
                    <th>What changed</th>
                  </tr>
                </thead>
                <tbody>
                  {data.entries.map((e) => (
                    <tr key={e.id}>
                      <td style={{ whiteSpace: 'nowrap' }}>{when(e.created_at)}</td>
                      <td>{e.actor_email || 'System'}</td>
                      <td>
                        <span className="pa-pill is-muted">{e.area}</span>
                      </td>
                      <td>{e.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="pa-empty">No changes recorded yet. Changes made from now on appear here.</p>
          )
        ) : null}
      </section>
    </SettingsShell>
  )
}

/* ---------------- Data privacy (POPIA) ---------------- */

const DATA_LABELS = { guests: 'Guest records', reservations: 'Reservations', enquiries: 'Enquiries', onlineOrders: 'Online orders', orders: 'Website orders', posCustomers: 'POS customers' }

export function SettingsPrivacy() {
  const toast = useToast()
  const confirm = useConfirm()
  const settings = useLoad(api.getPrivacy)
  const [form, setForm] = useState(null)
  const [query, setQuery] = useState('')
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (settings.data) setForm(settings.data)
  }, [settings.data])

  const save = async (event) => {
    event.preventDefault()
    setBusy(true)
    try {
      const res = await api.savePrivacy(form)
      settings.set(res?.data)
      toast.success('Privacy settings saved.')
    } catch (err) {
      toast.error(err?.message || 'Could not save.')
    } finally {
      setBusy(false)
    }
  }

  const search = async (event) => {
    event.preventDefault()
    setBusy(true)
    try {
      const res = await api.searchGuestData(query)
      setResult(res?.data)
    } catch (err) {
      toast.error(err?.message || 'Search failed.')
    } finally {
      setBusy(false)
    }
  }

  const exportResult = () => {
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'guest-data.json'
    a.click()
    URL.revokeObjectURL(url)
  }

  const erase = async () => {
    const ok = await confirm({
      title: 'Erase this guest’s personal data?',
      message: 'Their name, phone and email are removed from bookings, enquiries, orders and your POS customer list. Sales totals stay. This cannot be undone.',
      confirmLabel: 'Erase data',
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await api.eraseGuestData(query)
      const total = Object.values(res?.data?.erased || {}).reduce((s, n) => s + n, 0)
      toast.success(`Erased personal data from ${total} record(s).`)
      if (res?.data?.posErrors?.length) toast.error(`The POS refused ${res.data.posErrors.length} customer record(s); remove them in the POS.`)
      setResult(null)
      setQuery('')
    } catch (err) {
      toast.error(err?.message || 'Could not erase the data.')
    } finally {
      setBusy(false)
    }
  }

  const total = result ? Object.values(result.counts).reduce((s, n) => s + n, 0) : 0

  return (
    <SettingsShell title="Data privacy (POPIA)" desc="Handle guests’ requests to see or delete their personal information, as the Protection of Personal Information Act requires.">
      <LoadNote state={settings} what="privacy settings" />
      {form ? (
        <form className="pa-card" onSubmit={save}>
          <div className="pa-card-head">
            <div>
              <h2>Information Officer</h2>
              <p className="pa-sub">The person guests contact about their personal information. By default this is the owner.</p>
            </div>
          </div>
          <div className="pa-form-grid">
            <label>
              Name
              <input value={form.officerName} onChange={(e) => setForm({ ...form, officerName: e.target.value })} />
            </label>
            <label>
              Email
              <input type="email" value={form.officerEmail} onChange={(e) => setForm({ ...form, officerEmail: e.target.value })} />
            </label>
            <label>
              Phone
              <input type="tel" value={form.officerPhone} onChange={(e) => setForm({ ...form, officerPhone: e.target.value })} />
            </label>
            <label>
              Keep guest contact details for
              <select value={form.retentionMonths} onChange={(e) => setForm({ ...form, retentionMonths: Number(e.target.value) })} style={{ height: 42, border: '1px solid #ece8df', borderRadius: 12, padding: '0 10px', font: 'inherit' }}>
                {form.retentionChoices.map((m) => (
                  <option key={m} value={m}>
                    {m ? `${m} months, then remove automatically` : 'Keep until I remove them'}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="pa-savebar">
            <span>{form.lastRetentionRun ? `Old records last cleaned ${when(form.lastRetentionRun)}` : ''}</span>
            <button type="submit" className="pa-btn is-primary" disabled={busy}>
              Save
            </button>
          </div>
        </form>
      ) : null}

      <section className="pa-card">
        <h2>Guest data request</h2>
        <p className="pa-sub" style={{ marginBottom: 12 }}>
          Search by the guest’s phone number or email to see what you hold about them, download it for them, or erase it.
        </p>
        <form className="pa-add-row" onSubmit={search} style={{ marginTop: 0 }}>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="+27 82 123 4567 or guest@email.com" />
          <button type="submit" className="pa-btn is-primary" disabled={busy || query.trim().length < 5}>
            Search
          </button>
        </form>
        {result ? (
          <div style={{ marginTop: 16 }}>
            <div className="pa-tiles">
              {Object.entries(result.counts).map(([k, n]) => (
                <div key={k} className="pa-tile">
                  <small>{DATA_LABELS[k] || k}</small>
                  <strong>{n}</strong>
                </div>
              ))}
            </div>
            {total ? (
              <div className="pa-actions">
                <button type="button" className="pa-btn" onClick={exportResult}>
                  Download their data
                </button>
                <button type="button" className="pa-btn is-danger" disabled={busy} onClick={erase}>
                  Erase their personal data
                </button>
              </div>
            ) : (
              <p className="pa-empty">No personal data found for this guest.</p>
            )}
          </div>
        ) : null}
      </section>
    </SettingsShell>
  )
}
