// Guest messages go out through the restaurant's own email / WhatsApp account when it has
// connected one (Integrations → Messaging), otherwise through the IROAS platform service.

import { db } from '../infra/db.js'
import { openSecret } from './secretBox.js'
import { isEmailConfigured, sendEmail, sendEmailWithAccount } from './emailService.js'
import { getWhatsAppSettings, isWhatsAppConfigured, sendWhatsAppMessage } from './whatsappService.js'

const EMAIL_ORDER = ['zeptomail', 'gmail', 'smtp']

function connectionRows(restaurantId) {
  if (!restaurantId) return []
  return db
    .prepare(`SELECT * FROM tenant_connections WHERE restaurant_id = ? AND kind = 'messaging' AND enabled = 1`)
    .all(restaurantId)
}

function parse(row) {
  let config = {}
  try {
    config = JSON.parse(row.config_json || '{}')
  } catch {
    config = {}
  }
  return { config, secrets: openSecret(row.secret_enc) || {} }
}

/** The restaurant's own email account, or null. */
export function restaurantEmailAccount(restaurantId, onlyProvider = null) {
  const rows = connectionRows(restaurantId)
  for (const provider of onlyProvider ? [onlyProvider] : EMAIL_ORDER) {
    const row = rows.find((r) => r.provider === provider)
    if (!row) continue
    const { config, secrets } = parse(row)
    if (provider === 'zeptomail' && secrets.apiToken && config.fromEmail) {
      return { provider: 'zeptomail', apiToken: secrets.apiToken, fromEmail: config.fromEmail, fromName: config.fromName || '' }
    }
    if (provider === 'gmail' && secrets.appPassword && config.email) {
      return { provider: 'smtp', host: 'smtp.gmail.com', port: 465, secure: true, user: config.email, pass: secrets.appPassword.replace(/\s+/g, ''), fromEmail: config.email, fromName: config.fromName || '' }
    }
    if (provider === 'smtp' && secrets.password && config.host && config.fromEmail) {
      const port = Number(config.port) || 587
      return { provider: 'smtp', host: config.host, port, secure: port === 465, user: config.username, pass: secrets.password, fromEmail: config.fromEmail, fromName: config.fromName || '' }
    }
  }
  return null
}

/** The restaurant's own WhatsApp account, or null. */
export function restaurantWhatsAppAccount(restaurantId) {
  const row = connectionRows(restaurantId).find((r) => r.provider === 'whatsapp')
  if (!row) return null
  const { config, secrets } = parse(row)
  if (!config.phoneNumberId || !secrets.accessToken) return null
  return {
    phoneNumberId: config.phoneNumberId,
    accessToken: secrets.accessToken,
    languageCode: config.languageCode || 'en',
    templates: { bookingConfirmation: config.bookingTemplate || '', orderConfirmation: config.orderTemplate || '' },
  }
}

export function canEmailGuests(restaurantId) {
  return Boolean(restaurantEmailAccount(restaurantId)) || isEmailConfigured()
}

/** Returns the send result; throws on failure so callers can queue/retry. */
export async function sendGuestEmail(restaurantId, mail, { fromName } = {}) {
  const account = restaurantEmailAccount(restaurantId)
  if (account) return sendEmailWithAccount({ ...account, fromName: account.fromName || fromName || account.fromEmail }, mail)
  return sendEmail(mail)
}

/** Best effort, like a notification: never throws. messageType: bookingConfirmation | orderConfirmation */
export async function sendGuestWhatsApp(restaurantId, messageType, to, params = []) {
  const own = restaurantWhatsAppAccount(restaurantId)
  try {
    if (own) {
      const templateName = own.templates[messageType]
      if (!templateName) return { skipped: true, reason: 'no_template' }
      return { skipped: false, data: await sendWhatsAppMessage(to, templateName, { languageCode: own.languageCode, params, account: own }) }
    }
    const platform = getWhatsAppSettings()
    if (!platform.features[messageType]) return { skipped: true, reason: 'disabled' }
    if (!isWhatsAppConfigured()) return { skipped: true, reason: 'not_configured' }
    const tpl = platform.templates[messageType]
    if (!tpl?.templateName) return { skipped: true, reason: 'no_template' }
    return { skipped: false, data: await sendWhatsAppMessage(to, tpl.templateName, { languageCode: tpl.languageCode, params }) }
  } catch (err) {
    console.warn(`[whatsapp] restaurant=${restaurantId} ${messageType} send failed:`, err.message || err)
    return { skipped: true, reason: 'send_failed', error: err.message || String(err) }
  }
}

/** Owner's "Send test" button for a messaging provider. */
export async function sendMessagingTest(restaurantId, provider, { to, restaurantName }) {
  if (provider === 'whatsapp') {
    const own = restaurantWhatsAppAccount(restaurantId)
    if (!own) throw Object.assign(new Error('Save your WhatsApp details first.'), { status: 400 })
    const phone = String(to || '').replace(/[^\d]/g, '')
    if (phone.length < 9) throw Object.assign(new Error('Enter the phone number to send the test to, with country code (e.g. 27821234567).'), { status: 400 })
    await sendWhatsAppMessage(phone, 'hello_world', { languageCode: 'en_US', account: own })
    return { sentTo: `+${phone}` }
  }
  if (!EMAIL_ORDER.includes(provider)) throw Object.assign(new Error('Unknown messaging provider.'), { status: 404 })
  const account = restaurantEmailAccount(restaurantId, provider)
  if (!account) throw Object.assign(new Error('Save and switch on these email details first.'), { status: 400 })
  const recipient = String(to || '').trim()
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(recipient)) throw Object.assign(new Error('Enter the email address to send the test to.'), { status: 400 })
  await sendEmailWithAccount(
    { ...account, fromName: account.fromName || restaurantName || account.fromEmail },
    { to: recipient, subject: `Test email from ${restaurantName || 'your restaurant'}`, body: `This is a test from IROAS.\n\nBooking confirmations, order updates and reminders to your guests will now be sent from ${account.fromEmail}.` },
  )
  return { sentTo: recipient }
}
