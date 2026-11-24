import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import './ConfirmDialog.css'

const ConfirmContext = createContext(null)

export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null)

  const confirm = useCallback((options = {}) => {
    return new Promise((resolve) => {
      setState({
        title: options.title || 'Are you sure?',
        message: options.message || '',
        confirmLabel: options.confirmLabel || 'Delete',
        cancelLabel: options.cancelLabel || 'Cancel',
        tone: options.tone === 'danger' || !options.tone ? 'danger' : 'primary',
        resolve,
      })
    })
  }, [])

  const close = (value) => {
    state?.resolve(value)
    setState(null)
  }

  useEffect(() => {
    if (!state) return undefined
    const onKey = (event) => {
      if (event.key === 'Escape') close(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [state])

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {state ? (
        <div className="confirm-overlay" role="presentation" onClick={() => close(false)}>
          <div
            className="confirm-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-title"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="confirm-kicker">Please confirm</p>
            <h2 id="confirm-title">{state.title}</h2>
            {state.message ? <p className="confirm-message">{state.message}</p> : null}
            <div className="confirm-actions">
              <button type="button" className="confirm-btn confirm-cancel" onClick={() => close(false)}>
                {state.cancelLabel}
              </button>
              <button
                type="button"
                className={`confirm-btn confirm-ok${state.tone === 'danger' ? ' is-danger' : ''}`}
                onClick={() => close(true)}
              >
                {state.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </ConfirmContext.Provider>
  )
}

export function useConfirm() {
  const confirm = useContext(ConfirmContext)
  if (!confirm) throw new Error('useConfirm must be used within ConfirmProvider')
  return confirm
}
