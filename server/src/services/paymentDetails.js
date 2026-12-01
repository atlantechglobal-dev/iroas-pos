// How each POS payment method works for this restaurant (stored in restaurants.settings_json):
//   paymentDetails: { [mode]: { kind, ...fields } }, paymentEnabledModes: [mode]

import { db } from '../infra/db.js'

export const PAYMENT_KINDS = ['cash', 'card', 'eft', 'qr', 'online']
export const ACCOUNT_TYPES = ['Cheque', 'Current', 'Savings', 'Business']
const MAX_QR_BYTES = 400_000

export class PaymentDetailsError extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.name = 'PaymentDetailsError'
    this.code = code
    this.status = status
  }
}

const clean = (value, max = 120) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

function readSettings(restaurantId) {
  const row = db.prepare('SELECT settings_json FROM restaurants WHERE id = ?').get(restaurantId)
  try {
    return JSON.parse(row?.settings_json || '{}') || {}
  } catch {
    return {}
  }
}

function writeSettings(restaurantId, settings) {
  db.prepare(`UPDATE restaurants SET settings_json = ?, updated_at = datetime('now') WHERE id = ?`).run(JSON.stringify(settings), restaurantId)
}

export function defaultKind(mode, type = '') {
  const name = String(mode || '').toLowerCase()
  if (name === 'cash' || type === 'Cash') return 'cash'
  if (/snapscan|zapper|qr|scan/.test(name)) return 'qr'
  if (/eft|transfer|bank|wire|deposit/.test(name)) return 'eft'
  if (/online|payfast|ozow|yoco online|peach|paystack/.test(name)) return 'online'
  return 'card'
}

export function getPaymentDetails(restaurantId) {
  const settings = readSettings(restaurantId)
  return settings.paymentDetails && typeof settings.paymentDetails === 'object' ? settings.paymentDetails : {}
}

export function rememberEnabledModes(restaurantId, modes) {
  const settings = readSettings(restaurantId)
  settings.paymentEnabledModes = modes
  writeSettings(restaurantId, settings)
}

function cleanQr(dataUrl) {
  const value = String(dataUrl || '')
  if (!value) return ''
  const match = /^data:(image\/(png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(value)
  if (!match) throw new PaymentDetailsError('invalid_qr', 'Upload the QR code as a PNG, JPEG or WebP image.')
  if (Buffer.from(match[3], 'base64').length > MAX_QR_BYTES) throw new PaymentDetailsError('invalid_qr', 'The QR image must be under 400 KB.')
  return value
}

/** input: { kind, bankName, accountHolder, accountNumber, branchCode, accountType, referenceHint, walletName, qrImage, terminal, gateway, note, showToGuests } */
export function savePaymentDetails(restaurantId, mode, input = {}) {
  const name = clean(mode, 60)
  if (!name) throw new PaymentDetailsError('mode_required', 'Choose a payment method.')
  const kind = PAYMENT_KINDS.includes(input.kind) ? input.kind : null
  if (!kind) throw new PaymentDetailsError('invalid_kind', 'Choose how this method works.')
  const details = { kind, note: clean(input.note, 200) }

  if (kind === 'eft') {
    Object.assign(details, {
      bankName: clean(input.bankName, 60),
      accountHolder: clean(input.accountHolder, 80),
      accountNumber: String(input.accountNumber || '').replace(/\D/g, ''),
      branchCode: String(input.branchCode || '').replace(/\D/g, ''),
      accountType: ACCOUNT_TYPES.includes(input.accountType) ? input.accountType : 'Cheque',
      referenceHint: clean(input.referenceHint, 60) || 'Your order number',
    })
    if (!details.bankName || !details.accountHolder) throw new PaymentDetailsError('bank_required', 'Enter the bank and account holder.')
    if (!/^\d{6,16}$/.test(details.accountNumber)) throw new PaymentDetailsError('invalid_account', 'Enter a valid account number.')
    if (!/^\d{4,8}$/.test(details.branchCode)) throw new PaymentDetailsError('invalid_branch_code', 'Enter a valid branch code.')
  }
  if (kind === 'qr') {
    const previous = getPaymentDetails(restaurantId)[name]
    details.walletName = clean(input.walletName, 40) || name
    details.qrImage = input.qrImage === undefined ? previous?.qrImage || '' : cleanQr(input.qrImage)
    details.paymentLink = /^https:\/\/\S+$/.test(String(input.paymentLink || '').trim()) ? String(input.paymentLink).trim().slice(0, 300) : ''
    if (!details.qrImage && !details.paymentLink) throw new PaymentDetailsError('qr_required', 'Upload your merchant QR code or add your payment link.')
  }
  if (kind === 'card') details.terminal = clean(input.terminal, 60)
  if (kind === 'online') details.gateway = clean(input.gateway, 40)
  details.showToGuests = (kind === 'eft' || kind === 'qr') && input.showToGuests !== false

  const settings = readSettings(restaurantId)
  settings.paymentDetails = { ...(settings.paymentDetails || {}), [name]: details }
  writeSettings(restaurantId, settings)
  return settings.paymentDetails
}

/** What the guest website shows: EFT bank details and wallet QR codes for methods that are on. */
export function guestPaymentOptions(settings) {
  const enabled = Array.isArray(settings.paymentEnabledModes) ? new Set(settings.paymentEnabledModes) : null
  return Object.entries(settings.paymentDetails || {})
    .filter(([mode, d]) => d?.showToGuests && (!enabled || enabled.has(mode)) && (d.kind === 'eft' || d.kind === 'qr'))
    .map(([mode, d]) =>
      d.kind === 'eft'
        ? { mode, kind: 'eft', bankName: d.bankName, accountHolder: d.accountHolder, accountNumber: d.accountNumber, branchCode: d.branchCode, accountType: d.accountType, referenceHint: d.referenceHint }
        : { mode, kind: 'qr', walletName: d.walletName, qrImage: d.qrImage, paymentLink: d.paymentLink },
    )
}
