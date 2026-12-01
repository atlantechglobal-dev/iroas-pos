// Alerts for the restaurant team (new orders, bookings, enquiries). They go to the "Send alerts to"
// address from Notifications (or the owner's login email) through the restaurant's own email account.

import { db } from '../infra/db.js'
import { queueEmail } from './identityService.js'
import { sendGuestEmail } from './restaurantMessaging.js'

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

function settingsOf(restaurant) {
  try {
    return JSON.parse(restaurant?.settings_json || '{}') || {}
  } catch {
    return {}
  }
}

export function cleanAlertEmails(value) {
  return String(value || '')
    .split(/[,;\s]+/)
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean)
}

/** Recipients for team alerts: the saved alert emails, else the owner's login email. */
export function ownerAlertRecipients(restaurant) {
  const saved = cleanAlertEmails(settingsOf(restaurant).alertEmail).filter((e) => EMAIL_RE.test(e))
  if (saved.length) return saved
  const owner = db.prepare('SELECT email FROM users WHERE id = ?').get(restaurant.owner_id)
  return owner?.email ? [owner.email] : []
}

/** Never throws: falls back to the IROAS outbox (which retries) if the restaurant account fails. */
export async function sendOwnerAlert(restaurant, { subject, body }) {
  for (const to of ownerAlertRecipients(restaurant)) {
    try {
      await sendGuestEmail(restaurant.id, { to, subject, body }, { fromName: restaurant.name })
    } catch (err) {
      console.warn(`[owner-alert] restaurant=${restaurant.id} direct send failed, queued: ${err.message}`)
      queueEmail({ to, subject, body })
    }
  }
}
