import { STORAGE_KEYS } from '@/shared/constants/storageKeys'

export function getToken() {
  return localStorage.getItem(STORAGE_KEYS.TOKEN)
}

export function getStoredUser() {
  const raw = localStorage.getItem(STORAGE_KEYS.USER)
  if (!raw) return null

  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function setSession(token, user) {
  localStorage.setItem(STORAGE_KEYS.TOKEN, token)
  localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user))
}

export function clearSession() {
  localStorage.removeItem(STORAGE_KEYS.TOKEN)
  localStorage.removeItem(STORAGE_KEYS.USER)
  localStorage.removeItem('iroas_branch')
}

export function hasSession() {
  return Boolean(getToken() && getStoredUser())
}

const BRANCH_KEY = 'iroas_branch'

/** The owner's selected POS branch ("main" or a branch id), sent as X-IROAS-Branch. */
export function getSelectedBranch() {
  try {
    return localStorage.getItem(BRANCH_KEY) || 'main'
  } catch {
    return 'main'
  }
}

export function setSelectedBranch(key) {
  try {
    if (!key || key === 'main') localStorage.removeItem(BRANCH_KEY)
    else localStorage.setItem(BRANCH_KEY, String(key))
  } catch {
    /* storage unavailable */
  }
}
