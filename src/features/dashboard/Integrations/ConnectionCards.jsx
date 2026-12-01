import { useState } from 'react'
import { useToast } from '@/shared/ui/feedback/ToastProvider'
import { useConfirm } from '@/shared/ui/feedback/ConfirmDialog'
import { api } from '@/shared/lib/api'
import { Modal } from '@/features/dashboard/PosAdmin/posAdminShared'

const STATUS = {
  saved: { label: 'Saved', tone: '' },
  waiting: { label: 'Waiting for first order', tone: 'is-warn' },
  connected: { label: 'Receiving orders', tone: '' },
  error: { label: 'Needs attention', tone: 'is-bad' },
}

function statusOf(connection) {
  if (!connection) return null
  if (!connection.enabled) return { label: 'Off', tone: 'is-muted' }
  if (connection.lastError && connection.status !== 'connected') return { label: 'Needs attention', tone: 'is-bad' }
  return STATUS[connection.status] || { label: connection.status, tone: '' }
}

function ConnectionModal({ kind, provider, isNew, onClose, onSaved }) {
  const toast = useToast()
  const connection = provider.connection
  const [label, setLabel] = useState(connection?.label || '')
  const [config, setConfig] = useState(connection?.config || {})
  const [secrets, setSecrets] = useState({})
  const [enabled, setEnabled] = useState(connection ? connection.enabled : true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await api.saveConnection(kind, isNew ? 'custom' : provider.id, { label, config, secrets, enabled })
      toast.success(`${isNew ? label : provider.name} saved.`)
      onSaved(res?.data)
    } catch (err) {
      setError(err?.message || 'Could not save.')
      setBusy(false)
    }
  }

  return (
    <Modal
      title={isNew ? 'Add a delivery partner' : provider.name}
      subtitle={provider.blurb}
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <footer>
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="is-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </footer>
      }
    >
      {isNew || provider.custom ? (
        <label>
          Partner name
          <input autoFocus value={label} maxLength={60} disabled={!isNew} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Pick n Pay asap!" />
        </label>
      ) : null}
      {(provider.fields || []).map((field) =>
        field.secret ? (
          <label key={field.key}>
            {field.label}
            {field.required ? '' : ' (optional)'}
            <input
              type="password"
              autoComplete="new-password"
              value={secrets[field.key] || ''}
              placeholder={connection?.secrets?.[field.key] ? `Saved ${connection.secrets[field.key]} — leave blank to keep` : ''}
              onChange={(e) => setSecrets((s) => ({ ...s, [field.key]: e.target.value }))}
            />
          </label>
        ) : (
          <label key={field.key}>
            {field.label}
            {field.required ? '' : ' (optional)'}
            <input value={config[field.key] || ''} onChange={(e) => setConfig((c) => ({ ...c, [field.key]: e.target.value }))} />
          </label>
        ),
      )}
      <label style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} style={{ height: 18, width: 18 }} />
        Switched on
      </label>
      <p className="pa-hint">Keys are stored encrypted and are never shown again in full.</p>
      {error ? <p className="pa-error">{error}</p> : null}
    </Modal>
  )
}

function MessagingTestModal({ provider, onClose }) {
  const toast = useToast()
  const whatsapp = provider.channel === 'whatsapp'
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await api.sendMessagingTest(provider.id, to)
      toast.success(`Test sent to ${res?.data?.sentTo || to}. Check it arrived.`)
      onClose()
    } catch (err) {
      setError(err?.message || 'The test failed.')
      setBusy(false)
    }
  }

  return (
    <Modal
      title={`Send a test from ${provider.name}`}
      subtitle={whatsapp ? 'Sends Meta’s standard “hello_world” template to this number.' : 'Sends a short test email from your address.'}
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <footer>
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="is-primary" disabled={busy || !to.trim()}>
            {busy ? 'Sending…' : 'Send test'}
          </button>
        </footer>
      }
    >
      <label>
        {whatsapp ? 'WhatsApp number with country code' : 'Send to email'}
        <input autoFocus type={whatsapp ? 'tel' : 'email'} value={to} onChange={(e) => setTo(e.target.value)} placeholder={whatsapp ? '27821234567' : 'you@example.co.za'} />
      </label>
      {error ? <p className="pa-error">{error}</p> : null}
    </Modal>
  )
}

/** One integration group (payment gateways, delivery partners, directories) as cards. */
export function ConnectionGroup({ group, onChange }) {
  const toast = useToast()
  const confirm = useConfirm()
  const [editing, setEditing] = useState(null)
  const [testing, setTesting] = useState(null)
  const [busy, setBusy] = useState('')

  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success('Webhook URL copied.')
    } catch {
      toast.info(text)
    }
  }

  const remove = async (provider) => {
    const ok = await confirm({ title: `Remove ${provider.name || provider.connection?.label}?`, message: 'Its saved keys are deleted.', confirmLabel: 'Remove' })
    if (!ok) return
    setBusy(provider.id)
    try {
      const res = await api.deleteConnection(group.kind, provider.id)
      onChange(res?.data)
      toast.success('Removed.')
    } catch (err) {
      toast.error(err?.message || 'Could not remove.')
    } finally {
      setBusy('')
    }
  }

  const testOrder = async (provider) => {
    const ok = await confirm({
      title: 'Send a test order?',
      message: 'This places a real test order in your POS with two menu items, as if it came from this partner. You can cancel it in Incoming Orders.',
      confirmLabel: 'Send test order',
      tone: 'primary',
    })
    if (!ok) return
    setBusy(provider.id)
    try {
      const res = await api.sendDeliveryTestOrder(provider.id)
      onChange(res?.data?.view)
      const result = res?.data?.result
      if (result?.status === 'placed') toast.success(`Test order placed in your POS${result.invoice ? ` as ${result.invoice}` : ''}.`)
      else toast.info(`Test order sent. Status: ${result?.status || 'unknown'}.`)
    } catch (err) {
      toast.error(err?.message || 'The test order failed.')
    } finally {
      setBusy('')
    }
  }

  return (
    <section className="pa-card">
      <div className="pa-card-head">
        <div>
          <h2>{group.title}</h2>
          <p className="pa-sub">{group.description}</p>
        </div>
        {group.allowCustom ? (
          <button type="button" className="pa-btn" onClick={() => setEditing({ isNew: true, provider: { id: 'custom', name: '', blurb: 'Any delivery partner that can send orders to a webhook.', fields: group.providers.find((p) => p.custom)?.fields || [{ key: 'storeId', label: 'Your store ID with this partner', type: 'text' }, { key: 'apiKey', label: 'API key', secret: true }] } })}>
            + Add other partner
          </button>
        ) : null}
      </div>
      <div className="pa-combo-grid">
        {group.providers.map((provider) => {
          const connection = provider.connection
          const status = statusOf(connection)
          return (
            <article key={provider.id} className={`pa-combo${provider.comingSoon ? ' is-off' : ''}`}>
              <div className="pa-combo-top">
                <div>
                  <h3>{provider.name || connection?.label}</h3>
                  <p className="pa-sub">{provider.blurb}</p>
                </div>
                {provider.comingSoon ? (
                  <span className="pa-pill is-muted">Coming soon</span>
                ) : status ? (
                  <span className={`pa-pill ${status.tone}`}>{status.label}</span>
                ) : (
                  <span className="pa-pill is-muted">Not connected</span>
                )}
              </div>
              {connection?.webhookUrl ? (
                <div className="pa-webhook">
                  <small>Webhook URL — give this to {provider.name || connection.label}</small>
                  <div>
                    <code>{connection.webhookUrl}</code>
                    <button type="button" className="pa-btn is-small" onClick={() => copy(connection.webhookUrl)}>
                      Copy
                    </button>
                  </div>
                </div>
              ) : null}
              {connection?.lastError ? <p className="pa-sub" style={{ color: '#b23a30' }}>Last error: {connection.lastError}</p> : null}
              {connection?.lastEventAt ? <p className="pa-sub">Last order: {connection.lastEventAt}</p> : null}
              {!provider.comingSoon ? (
                <div className="pa-combo-foot">
                  <div className="pa-row-actions">
                    {connection && group.kind === 'messaging' ? (
                      <button type="button" className="pa-btn is-small" disabled={!connection.enabled} onClick={() => setTesting(provider)}>
                        Send test
                      </button>
                    ) : null}
                    {connection && group.kind === 'delivery' ? (
                      <button type="button" className="pa-btn is-small" disabled={busy === provider.id || !connection.enabled} onClick={() => testOrder(provider)}>
                        Send test order
                      </button>
                    ) : null}
                    {connection ? (
                      <button type="button" className="pa-btn is-small is-danger" disabled={busy === provider.id} onClick={() => remove(provider)}>
                        Remove
                      </button>
                    ) : null}
                    <button type="button" className={`pa-btn is-small${connection ? '' : ' is-primary'}`} onClick={() => setEditing({ provider })}>
                      {connection ? 'Edit' : 'Connect'}
                    </button>
                  </div>
                </div>
              ) : null}
            </article>
          )
        })}
      </div>
      {testing ? <MessagingTestModal provider={testing} onClose={() => setTesting(null)} /> : null}
      {editing ? (
        <ConnectionModal
          kind={group.kind}
          provider={editing.provider}
          isNew={Boolean(editing.isNew)}
          onClose={() => setEditing(null)}
          onSaved={(next) => {
            onChange(next)
            setEditing(null)
          }}
        />
      ) : null}
    </section>
  )
}
