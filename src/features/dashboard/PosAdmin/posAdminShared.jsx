export function money(value, currency = 'ZAR') {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return '—'
  if (!currency || currency === 'ZAR') return `R ${amount.toFixed(2)}`
  try {
    return new Intl.NumberFormat('en-ZA', { style: 'currency', currency }).format(amount)
  } catch {
    return `${currency} ${amount.toFixed(2)}`
  }
}

export function qty(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '0'
  return Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
}

/** Loading / not connected / error notes for a usePosResource result. Returns null when ready. */
export function PosResourceNote({ resource, what }) {
  if (resource.status === 'loading' && !resource.data) return <p className="pa-note">Loading {what}…</p>
  if (resource.status === 'not_connected') {
    return <p className="pa-note">Your POS is not connected yet. {what[0].toUpperCase() + what.slice(1)} will appear here once it is.</p>
  }
  if (resource.status === 'mapping_invalid') {
    return <p className="pa-note is-error">Your POS connection needs to be checked. Please contact IROAS support.</p>
  }
  if (resource.status === 'error') {
    return (
      <p className="pa-note is-error">
        Could not load {what}.{' '}
        <button type="button" className="pa-btn is-small" onClick={resource.reload}>
          Try again
        </button>
      </p>
    )
  }
  return null
}

export function Modal({ title, subtitle, wide = false, busy = false, onClose, onSubmit, children, footer }) {
  return (
    <div className="pa-modal-backdrop" role="presentation" onClick={() => !busy && onClose()}>
      <form
        className={`pa-modal${wide ? ' is-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit?.()
        }}
      >
        <header>
          <div>
            <h2>{title}</h2>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <button type="button" className="pa-close" aria-label="Close" disabled={busy} onClick={onClose}>
            ×
          </button>
        </header>
        {children}
        {footer}
      </form>
    </div>
  )
}
