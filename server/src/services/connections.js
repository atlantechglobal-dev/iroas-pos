// Owner-managed integrations. Non-secret settings live in config_json; secrets are
// sealed (secretBox) and only ever returned masked.

import { createHash, randomBytes } from 'node:crypto'
import { db } from '../infra/db.js'
import { maskSecret, openSecret, sealSecret } from './secretBox.js'
import { apiPublicUrl } from './onboardingPayment.js'
import { isEmailConfigured } from './emailService.js'
import { isWhatsAppConfigured } from './whatsappService.js'

const text = (key, label, extra = {}) => ({ key, label, type: 'text', ...extra })
const secret = (key, label, extra = {}) => ({ key, label, type: 'secret', secret: true, ...extra })

export const CATALOG = [
  {
    kind: 'payment_gateway',
    title: 'Online payments',
    description: 'Let guests pay online when they order from your website or table QR.',
    providers: [
      { id: 'yoco', name: 'Yoco', blurb: 'Card payments online. Works with your Yoco account.', fields: [text('publicKey', 'Public key', { required: true }), secret('secretKey', 'Secret key', { required: true })] },
      {
        id: 'payfast',
        name: 'Payfast',
        blurb: 'Cards, Instant EFT, SnapScan and Zapper in one checkout.',
        fields: [text('merchantId', 'Merchant ID', { required: true }), secret('merchantKey', 'Merchant key', { required: true }), secret('passphrase', 'Passphrase')],
      },
      { id: 'ozow', name: 'Ozow', blurb: 'Instant EFT straight from the guest’s bank.', fields: [text('siteCode', 'Site code', { required: true }), secret('apiKey', 'API key', { required: true }), secret('privateKey', 'Private key', { required: true })] },
      { id: 'peach', name: 'Peach Payments', blurb: 'Cards, wallets and EFT for larger businesses.', fields: [text('entityId', 'Entity ID', { required: true }), secret('accessToken', 'Access token', { required: true })] },
      { id: 'paystack', name: 'Paystack', blurb: 'Cards and EFT with simple pricing.', fields: [text('publicKey', 'Public key', { required: true }), secret('secretKey', 'Secret key', { required: true })] },
    ],
  },
  {
    kind: 'delivery',
    title: 'Delivery partners',
    description: 'Orders from delivery apps go straight into your POS and kitchen, without retyping.',
    allowCustom: true,
    providers: [
      { id: 'uber_eats', name: 'Uber Eats', blurb: 'South Africa’s largest food delivery app.', fields: [text('storeId', 'Store ID', { required: true }), text('clientId', 'Client ID'), secret('clientSecret', 'Client secret')] },
      { id: 'mr_d', name: 'Mr D', blurb: 'Mr D Food delivery, part of Takealot.', fields: [text('storeId', 'Restaurant ID', { required: true }), secret('apiKey', 'API key')] },
      { id: 'bolt_food', name: 'Bolt Food', blurb: 'Bolt’s food delivery service.', fields: [text('storeId', 'Provider ID', { required: true }), secret('apiKey', 'API key')] },
    ],
    customFields: [text('storeId', 'Your store ID with this partner'), secret('apiKey', 'API key')],
  },
  {
    kind: 'messaging',
    title: 'Messaging',
    description: 'Booking confirmations, order updates and reminders go to your guests from your own email and WhatsApp. Until you connect one, IROAS sends them for you.',
    providers: [
      {
        id: 'zeptomail',
        name: 'ZeptoMail',
        blurb: 'Transactional email by Zoho. Paste your Send Mail token.',
        channel: 'email',
        fields: [text('fromEmail', 'From email (verified in ZeptoMail)', { required: true }), text('fromName', 'From name'), secret('apiToken', 'Send Mail token', { required: true })],
      },
      {
        id: 'gmail',
        name: 'Gmail',
        blurb: 'Send from your Gmail or Google Workspace address with an App Password.',
        channel: 'email',
        fields: [text('email', 'Gmail address', { required: true }), text('fromName', 'From name'), secret('appPassword', 'App Password (16 characters)', { required: true })],
      },
      {
        id: 'smtp',
        name: 'Other email (SMTP)',
        blurb: 'Any mail server: Outlook, your web host, and others.',
        channel: 'email',
        fields: [
          text('host', 'SMTP server', { required: true }),
          text('port', 'Port (587 or 465)', { required: true }),
          text('username', 'Username', { required: true }),
          secret('password', 'Password', { required: true }),
          text('fromEmail', 'From email', { required: true }),
          text('fromName', 'From name'),
        ],
      },
      {
        id: 'whatsapp',
        name: 'WhatsApp Business',
        blurb: 'Meta WhatsApp Cloud API. Messages use your approved templates.',
        channel: 'whatsapp',
        fields: [
          text('phoneNumberId', 'Phone number ID', { required: true }),
          text('businessAccountId', 'WhatsApp Business account ID'),
          secret('accessToken', 'Permanent access token', { required: true }),
          text('bookingTemplate', 'Booking confirmation template name'),
          text('orderTemplate', 'Order confirmation template name'),
          text('languageCode', 'Template language (e.g. en)'),
        ],
      },
    ],
  },
  {
    kind: 'directory',
    title: 'Directory listings',
    description: 'Keep your restaurant listed and up to date on business directories.',
    providers: [
      { id: 'bigdot', name: 'BigDot Global', blurb: 'Your BigDot Global business listing.', fields: [text('listingUrl', 'Listing URL or ID', { required: true }), secret('apiKey', 'API key')] },
      { id: 'google_business', name: 'Google Business Profile', blurb: 'Hours, menu and photos on Google Search and Maps.', comingSoon: true, fields: [] },
      { id: 'tripadvisor', name: 'Tripadvisor', blurb: 'Reviews and listing on Tripadvisor.', comingSoon: true, fields: [] },
      { id: 'yelp', name: 'Yelp', blurb: 'Listing and reviews on Yelp.', comingSoon: true, fields: [] },
    ],
  },
]

export class ConnectionError extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.name = 'ConnectionError'
    this.code = code
    this.status = status
  }
}

const clean = (value, max = 200) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

function findProvider(kind, providerId) {
  const group = CATALOG.find((g) => g.kind === kind)
  if (!group) return null
  const known = group.providers.find((p) => p.id === providerId)
  if (known) return { group, provider: known }
  if (group.allowCustom && /^custom-[a-z0-9-]{2,40}$/.test(providerId)) {
    return { group, provider: { id: providerId, name: '', custom: true, fields: group.customFields } }
  }
  return null
}

function parseJson(value, fallback) {
  try {
    return JSON.parse(value || '')
  } catch {
    return fallback
  }
}

export function deliveryWebhookUrl(token) {
  return `${apiPublicUrl()}/api/webhooks/delivery/${token}`
}

function publicRow(row, provider) {
  const config = parseJson(row.config_json, {})
  const secrets = openSecret(row.secret_enc) || {}
  const masked = {}
  for (const field of provider.fields || []) {
    if (field.secret && secrets[field.key]) masked[field.key] = maskSecret(secrets[field.key])
  }
  return {
    id: row.id,
    configured: true,
    enabled: row.enabled === 1,
    status: row.status,
    label: row.label || '',
    config,
    secrets: masked,
    webhookUrl: row.webhook_token ? deliveryWebhookUrl(row.webhook_token) : null,
    lastEventAt: row.last_event_at,
    lastError: row.last_error,
    updatedAt: row.updated_at,
  }
}

export function listConnections(restaurantId) {
  const rows = db.prepare('SELECT * FROM tenant_connections WHERE restaurant_id = ?').all(restaurantId)
  const groups = CATALOG.map((group) => {
    const providers = group.providers.map((provider) => {
      const row = rows.find((r) => r.kind === group.kind && r.provider === provider.id)
      return { ...provider, connection: row ? publicRow(row, provider) : null }
    })
    if (group.allowCustom) {
      for (const row of rows.filter((r) => r.kind === group.kind && r.provider.startsWith('custom-'))) {
        const provider = { id: row.provider, name: row.label || 'Delivery partner', custom: true, blurb: 'Your own delivery partner.', fields: group.customFields }
        providers.push({ ...provider, connection: publicRow(row, provider) })
      }
    }
    return { kind: group.kind, title: group.title, description: group.description, allowCustom: Boolean(group.allowCustom), providers }
  })
  return {
    groups,
    platform: { email: isEmailConfigured(), whatsapp: isWhatsAppConfigured() },
  }
}

function slug(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
}

/** input: { label, config: {}, secrets: {}, enabled } — blank secrets keep the saved value. */
export function saveConnection(restaurantId, kind, providerId, input = {}) {
  let id = String(providerId || '')
  if (id === 'custom') {
    const name = clean(input.label, 60)
    if (name.length < 2) throw new ConnectionError('name_required', 'Enter the delivery partner’s name.')
    id = `custom-${slug(name)}`
  }
  const found = findProvider(kind, id)
  if (!found) throw new ConnectionError('unknown_provider', 'Unknown integration.', 404)
  const { group, provider } = found
  if (provider.comingSoon) throw new ConnectionError('coming_soon', `${provider.name} is coming soon.`, 409)

  const existing = db.prepare('SELECT * FROM tenant_connections WHERE restaurant_id = ? AND kind = ? AND provider = ?').get(restaurantId, kind, id)
  const oldSecrets = openSecret(existing?.secret_enc) || {}
  const config = {}
  const secrets = {}
  for (const field of provider.fields || []) {
    if (field.secret) {
      const value = clean(input.secrets?.[field.key], 500)
      if (value) secrets[field.key] = value
      else if (oldSecrets[field.key]) secrets[field.key] = oldSecrets[field.key]
    } else {
      const value = clean(input.config?.[field.key], 300)
      if (value) config[field.key] = value
    }
    if (field.required && !(field.secret ? secrets[field.key] : config[field.key])) {
      throw new ConnectionError('field_required', `Enter the ${field.label.toLowerCase()}.`)
    }
  }
  if (kind === 'messaging') {
    const email = config.fromEmail || config.email
    if (email !== undefined && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new ConnectionError('invalid_email', 'Enter a valid email address.')
    if (config.port !== undefined && !/^\d{2,5}$/.test(config.port)) throw new ConnectionError('invalid_port', 'Enter the SMTP port, usually 587 or 465.')
    if (config.phoneNumberId !== undefined && !/^\d{6,20}$/.test(config.phoneNumberId)) throw new ConnectionError('invalid_phone_id', 'The phone number ID is the long number from Meta, not your phone number.')
  }
  const label = provider.custom ? clean(input.label, 60) : provider.name
  const enabled = input.enabled === false ? 0 : 1
  const sealed = Object.keys(secrets).length ? sealSecret(secrets) : null

  if (existing) {
    db.prepare(
      `UPDATE tenant_connections SET label = ?, config_json = ?, secret_enc = ?, enabled = ?, updated_at = datetime('now') WHERE id = ?`,
    ).run(label, JSON.stringify(config), sealed, enabled, existing.id)
  } else {
    const token = group.kind === 'delivery' ? randomBytes(24).toString('hex') : null
    const status = group.kind === 'delivery' ? 'waiting' : 'saved'
    db.prepare(
      `INSERT INTO tenant_connections (restaurant_id, kind, provider, label, config_json, secret_enc, status, enabled, webhook_token)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(restaurantId, kind, id, label, JSON.stringify(config), sealed, status, enabled, token)
  }
  return listConnections(restaurantId)
}

export function deleteConnection(restaurantId, kind, providerId) {
  const result = db.prepare('DELETE FROM tenant_connections WHERE restaurant_id = ? AND kind = ? AND provider = ?').run(restaurantId, kind, String(providerId || ''))
  if (!result.changes) throw new ConnectionError('not_found', 'Integration not found.', 404)
  return listConnections(restaurantId)
}

export function findDeliveryConnection(token) {
  if (!/^[a-f0-9]{48}$/.test(String(token || ''))) return null
  return db.prepare(`SELECT * FROM tenant_connections WHERE kind = 'delivery' AND webhook_token = ?`).get(token) || null
}

export function getConnection(restaurantId, kind, providerId) {
  return db.prepare('SELECT * FROM tenant_connections WHERE restaurant_id = ? AND kind = ? AND provider = ?').get(restaurantId, kind, providerId) || null
}

export function markConnectionEvent(id, error = null) {
  db.prepare(
    `UPDATE tenant_connections SET last_event_at = datetime('now'), last_error = ?, status = CASE WHEN ? IS NULL THEN 'connected' ELSE status END WHERE id = ?`,
  ).run(error, error, id)
}

export function submissionIdFor(connectionId, externalId) {
  return `dlv-${connectionId}-${createHash('sha256').update(String(externalId)).digest('hex').slice(0, 24)}`
}
