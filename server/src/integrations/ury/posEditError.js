import { UryError } from './uryClient.js'

export class PosEditError extends Error {
  constructor(code, message, { status = 400 } = {}) {
    super(message)
    this.name = 'PosEditError'
    this.code = code
    this.status = status
  }
}

/** Turns URY validation/permission refusals into messages the owner can act on. */
export function rethrowPosEdit(err, forbiddenMessage = 'Your POS login cannot make this change.') {
  if (err instanceof PosEditError) throw err
  if (err instanceof UryError && err.code === 'validation') throw new PosEditError('rejected', err.message, { status: 422 })
  if (err instanceof UryError && err.code === 'forbidden') throw new PosEditError('forbidden', forbiddenMessage, { status: 403 })
  if (err instanceof UryError && err.code === 'not_found') {
    throw new PosEditError('not_found', err.message || 'Not found in the POS.', { status: 404 })
  }
  throw err
}

export function cleanText(value, max = 140) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
}

export function roundQty(value) {
  return Math.round(Number(value) * 1000) / 1000
}
