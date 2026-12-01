import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { apiRequest } from '@/shared/api/client'
import { setSession } from '@/shared/storage/authStorage'
import '@/features/dashboard/PosAdmin/PosAdmin.css'

const ROLE = { manager: 'a manager', accountant: 'an accountant (read-only)' }

export default function AcceptInvite() {
  const [params] = useSearchParams()
  const token = params.get('token') || ''
  const [invite, setInvite] = useState(null)
  const [error, setError] = useState('')
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    apiRequest(`/auth/invite?token=${encodeURIComponent(token)}`, { auth: false })
      .then(setInvite)
      .catch((err) => setError(err?.message || 'This invite link is not valid.'))
  }, [token])

  const submit = async (event) => {
    event.preventDefault()
    if (password !== repeat) {
      setError('The passwords do not match.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const res = await apiRequest('/auth/accept-invite', { method: 'POST', body: { token, password }, auth: false })
      setSession(res.token, res.user)
      window.location.assign('/dashboard')
    } catch (err) {
      setError(err?.message || 'Could not accept the invite.')
      setBusy(false)
    }
  }

  return (
    <main className="pos-admin-page" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 16, background: '#f7f6f2' }}>
      <form className="pa-card" onSubmit={submit} style={{ width: 'min(440px, 100%)', margin: 0 }}>
        <img src="/images/Logo9-1 1.svg" alt="IROAS" style={{ height: 26, marginBottom: 18 }} />
        {invite ? (
          <>
            <h1 style={{ fontSize: 24 }}>Join {invite.restaurant}</h1>
            <p className="pa-desc" style={{ marginBottom: 18 }}>
              Hi {invite.name}, you were invited as {ROLE[invite.role] || invite.role}. Set a password for {invite.email} to start.
            </p>
            <div className="pa-form-grid" style={{ gridTemplateColumns: '1fr' }}>
              <label>
                Password
                <input type="password" autoComplete="new-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
              </label>
              <label>
                Repeat password
                <input type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
              </label>
            </div>
            <p className="pa-sub" style={{ marginTop: 8 }}>At least 8 characters with letters and a number.</p>
            {error ? <p className="pa-note is-error" style={{ marginTop: 12 }}>{error}</p> : null}
            <button type="submit" className="pa-btn is-primary" disabled={busy || !password} style={{ width: '100%', marginTop: 16 }}>
              {busy ? 'Setting up…' : 'Set password and sign in'}
            </button>
          </>
        ) : error ? (
          <>
            <h1 style={{ fontSize: 22 }}>Invite not valid</h1>
            <p className="pa-desc">{error}</p>
          </>
        ) : (
          <p className="pa-desc">Checking your invite…</p>
        )}
      </form>
    </main>
  )
}
