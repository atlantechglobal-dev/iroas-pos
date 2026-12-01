// AES-256-GCM for secrets kept in SQLite (integration keys, branch POS logins).
// Key: SECRETS_KEY (32+ chars) or, if unset, derived from JWT_SECRET.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { getEnv } from '../config/env.js'

function key() {
  const raw = getEnv('SECRETS_KEY') || `${getEnv('JWT_SECRET')}:iroas-secrets`
  if (!raw || raw === ':iroas-secrets') throw new Error('SECRETS_KEY or JWT_SECRET must be set to store secrets.')
  return createHash('sha256').update(raw).digest()
}

export function sealSecret(value) {
  if (value == null) return null
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key(), iv)
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join('.')
}

export function openSecret(sealed) {
  if (!sealed) return null
  const [version, iv, tag, data] = String(sealed).split('.')
  if (version !== 'v1' || !iv || !tag || !data) return null
  try {
    const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'))
    decipher.setAuthTag(Buffer.from(tag, 'base64'))
    const plain = Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8')
    return JSON.parse(plain)
  } catch {
    return null
  }
}

/** "sk_live_abcd1234" -> "••••1234" */
export function maskSecret(value) {
  const text = String(value || '')
  if (!text) return ''
  return `••••${text.slice(-4)}`
}
