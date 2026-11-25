// URY staff, scoped by the mapped restaurant's Branch:
//   POST ury.ury.api.dashboard.get_module_records { doctype: "User", branch }
//   POST frappe.client.insert { doc: User } to add a user
// Branch → URY User still decides who belongs to this restaurant.

import { UryError } from './uryClient.js'

const SYSTEM_USERS = new Set(['Administrator', 'Guest'])
const EMPLOYEE_FIELDS = ['name', 'employee_name', 'designation', 'department', 'status', 'branch', 'user_id', 'date_of_joining']
export const STAFF_ROLES = ['URY Cashier', 'URY Captain', 'URY Manager']

function mapModuleUser(user, roomByUser) {
  const id = user.name || user.email
  const roleNames = (user.roles || []).map((row) => row?.role).filter(Boolean)
  const role = STAFF_ROLES.find((name) => roleNames.includes(name)) || ''
  return {
    id,
    name: user.full_name || [user.first_name, user.last_name].filter(Boolean).join(' ') || id,
    email: user.email || id,
    designation: '',
    department: '',
    room: roomByUser.get(id) || '',
    active: user.enabled === 1,
    employeeStatus: '',
    joinedOn: null,
    posAccess: Boolean(role),
    role,
  }
}

async function moduleUsers(client, branch) {
  const body = await client.post('ury.ury.api.dashboard.get_module_records', {
    doctype: 'User',
    branch,
  })
  return Array.isArray(body?.message) ? body.message : []
}

/** `tenant` comes from resolveUryTenant(); its branch is the verified mapped branch. */
export async function listUryStaff(tenant) {
  const { client, uryRestaurant, branch, integrationUser } = tenant
  const hidden = new Set([...SYSTEM_USERS, integrationUser])
  const branchDoc = (await client.getDoc('Branch', branch)).docs[0]
  const roomByUser = new Map()
  for (const row of branchDoc.user || []) {
    if (row.parent !== branchDoc.name || !row.user || hidden.has(row.user)) continue
    if (!roomByUser.has(row.user)) roomByUser.set(row.user, row.room || '')
  }

  try {
    const records = await moduleUsers(client, branch)
    const staff = records
      .filter((user) => {
        const id = user?.name || user?.email
        return id && roomByUser.has(id)
      })
      .map((user) => mapModuleUser(user, roomByUser))
    staff.sort((a, b) => a.name.localeCompare(b.name))
    return { branch, staff }
  } catch (err) {
    if (!(err instanceof UryError)) throw err
  }

  const { getDoc, getList } = client
  const branchUsers = [...roomByUser.keys()]

  const [byBranch, byUser, users, profiles] = await Promise.all([
    getList('Employee', { fields: EMPLOYEE_FIELDS, filters: { branch } }),
    branchUsers.length
      ? getList('Employee', { fields: EMPLOYEE_FIELDS, filters: { user_id: ['in', branchUsers] } })
      : [],
    branchUsers.length
      ? getList('User', { fields: ['name', 'full_name', 'enabled'], filters: { name: ['in', branchUsers] } })
      : [],
    getList('POS Profile', { fields: ['name', 'restaurant', 'disabled'], filters: { restaurant: uryRestaurant } }),
  ])

  const posUsers = new Set()
  for (const profile of profiles) {
    if (profile.restaurant !== uryRestaurant || profile.disabled === 1) continue
    const doc = (await getDoc('POS Profile', profile.name)).docs[0]
    for (const row of doc.applicable_for_users || []) if (row.user) posUsers.add(row.user)
  }

  const userById = new Map(users.map((u) => [u.name, u]))
  const employees = new Map()
  for (const emp of [...byBranch, ...byUser]) {
    const inBranch = emp.branch === branch || (emp.user_id && roomByUser.has(emp.user_id))
    if (inBranch) employees.set(emp.name, emp)
  }

  const staff = []
  const seenUsers = new Set()
  for (const emp of employees.values()) {
    const user = emp.user_id ? userById.get(emp.user_id) : null
    if (emp.user_id) seenUsers.add(emp.user_id)
    staff.push({
      id: emp.name,
      name: emp.employee_name || user?.full_name || emp.name,
      email: emp.user_id || '',
      designation: emp.designation || '',
      department: emp.department || '',
      room: emp.user_id ? roomByUser.get(emp.user_id) || '' : '',
      active: emp.status === 'Active' && (!user || user.enabled === 1),
      employeeStatus: emp.status || '',
      joinedOn: emp.date_of_joining || null,
      posAccess: Boolean(emp.user_id && posUsers.has(emp.user_id)),
    })
  }
  for (const userId of branchUsers) {
    if (seenUsers.has(userId)) continue
    const user = userById.get(userId)
    staff.push({
      id: userId,
      name: user?.full_name || userId,
      email: userId,
      designation: '',
      department: '',
      room: roomByUser.get(userId) || '',
      active: user ? user.enabled === 1 : false,
      employeeStatus: '',
      joinedOn: null,
      posAccess: posUsers.has(userId),
    })
  }
  staff.sort((a, b) => a.name.localeCompare(b.name))
  await attachStaffRoles(client, staff)
  return { branch, staff }
}

export class StaffEditError extends Error {
  constructor(message, status = 400, code = 'invalid_staff') {
    super(message)
    this.name = 'StaffEditError'
    this.status = status
    this.code = code
  }
}

function cleanName(value, label) {
  const text = String(value || '').trim().replace(/\s+/g, ' ')
  if (!text || text.length > 140) throw new StaffEditError(`${label} is required.`)
  if (/[\u0000-\u001f]/.test(text)) throw new StaffEditError(`${label} is not valid.`)
  return text
}

/** Fields the POS user form edits: first name, last name, user id, one URY role, enabled. */
export function normalizeStaffInput(input = {}, { requireUserId = true } = {}) {
  const firstName = cleanName(input.firstName, 'First name')
  const lastName = cleanName(input.lastName, 'Last name')
  const role = String(input.role || '').trim()
  if (!STAFF_ROLES.includes(role)) throw new StaffEditError('Choose a role.')
  const enabled = input.enabled === true || input.enabled === 1 || input.enabled === '1'
  const userId = String(input.userId || '').trim().toLowerCase()
  if (requireUserId && !/^[^@\s]+@[^@\s]+$/.test(userId)) {
    throw new StaffEditError('Enter a User ID like name@123.')
  }
  if (SYSTEM_USERS.has(userId)) throw new StaffEditError('This user cannot be changed.')
  return { firstName, lastName, userId, role, enabled }
}

function publicStaffUser(doc, role) {
  return {
    userId: doc.name,
    firstName: doc.first_name || '',
    lastName: doc.last_name || '',
    role,
    enabled: doc.enabled === 1 || doc.enabled === true,
  }
}

function chosenRole(doc) {
  const names = (doc.roles || []).map((row) => row?.role).filter(Boolean)
  return STAFF_ROLES.find((role) => names.includes(role)) || ''
}

async function attachStaffRoles(client, staff) {
  const ids = staff.map((row) => row.email).filter(Boolean)
  if (!ids.length) return
  let rows = []
  try {
    rows = await client.getList('Has Role', {
      fields: ['parent', 'role'],
      filters: { parenttype: 'User', parent: ['in', ids] },
    })
  } catch (err) {
    if (err instanceof UryError) return
    throw err
  }
  const byUser = new Map()
  for (const row of rows) {
    if (!STAFF_ROLES.includes(row.role)) continue
    if (!byUser.has(row.parent)) byUser.set(row.parent, row.role)
  }
  for (const member of staff) {
    member.role = byUser.get(member.email) || ''
  }
}

async function loadUser(tenant, userId) {
  const body = await tenant.client.post('frappe.client.get', { doctype: 'User', name: userId })
  const doc = body?.message
  if (!doc || doc.doctype !== 'User') throw new StaffEditError('Staff user was not found in the POS.', 404, 'not_found')
  return doc
}

async function assertBranchUser(tenant, userId) {
  if (!userId || SYSTEM_USERS.has(userId) || userId === tenant.integrationUser) {
    throw new StaffEditError('This user cannot be changed.', 403, 'forbidden')
  }
  const branchDoc = (await tenant.client.getDoc('Branch', tenant.branch)).docs[0]
  const onBranch = (branchDoc.user || []).some((row) => row.parent === branchDoc.name && row.user === userId)
  if (!onBranch) throw new StaffEditError('This user is not on your branch.', 404, 'not_found')
}

async function ensureBranchUser(tenant, userId) {
  const branchDoc = (await tenant.client.getDoc('Branch', tenant.branch)).docs[0]
  const onBranch = (branchDoc.user || []).some((row) => row.parent === branchDoc.name && row.user === userId)
  if (onBranch) return
  await tenant.client.post('frappe.client.insert', {
    doc: {
      doctype: 'URY User',
      parenttype: 'Branch',
      parent: tenant.branch,
      parentfield: 'user',
      user: userId,
    },
  })
}

async function ensurePosUser(tenant, userId) {
  if (!tenant.posProfile) return
  const profile = (await tenant.client.getDoc('POS Profile', tenant.posProfile)).docs[0]
  const listed = (profile.applicable_for_users || []).some((row) => row.user === userId)
  if (listed) return
  await tenant.client.post('frappe.client.insert', {
    doc: {
      doctype: 'POS Profile User',
      parenttype: 'POS Profile',
      parent: tenant.posProfile,
      parentfield: 'applicable_for_users',
      user: userId,
      default: 0,
    },
  })
}

function raisedFrappeMessages(body) {
  try {
    const raw = JSON.parse(body?._server_messages || '[]')
    return raw
      .map((entry) => (typeof entry === 'string' ? JSON.parse(entry) : entry))
      .filter((msg) => msg && Number(msg.raise_exception) === 1)
      .map((msg) => String(msg.message || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
  } catch {
    return []
  }
}

async function removeBranchUser(tenant, userId) {
  const branchDoc = (await tenant.client.getDoc('Branch', tenant.branch)).docs[0]
  const before = branchDoc.user || []
  const next = before.filter((row) => row.user !== userId)
  if (next.length === before.length) return
  branchDoc.user = next
  branchDoc.doctype = 'Branch'
  await tenant.client.post('frappe.client.save', { doc: branchDoc })
}

async function removePosUser(tenant, userId) {
  if (!tenant.posProfile) return
  const profile = (await tenant.client.getDoc('POS Profile', tenant.posProfile)).docs[0]
  const before = profile.applicable_for_users || []
  const next = before.filter((row) => row.user !== userId)
  if (next.length === before.length) return
  profile.applicable_for_users = next
  profile.doctype = 'POS Profile'
  await tenant.client.post('frappe.client.save', { doc: profile })
}

async function userOnAnotherBranch(tenant, userId) {
  try {
    const rows = await tenant.client.getList('URY User', {
      fields: ['parent', 'user'],
      filters: { user: userId },
    })
    return rows.some((row) => row.parent && row.parent !== tenant.branch)
  } catch (err) {
    if (err instanceof UryError) return false
    throw err
  }
}

async function disableStaffUser(tenant, userId) {
  await tenant.client.post('frappe.client.set_value', {
    doctype: 'User',
    name: userId,
    fieldname: 'enabled',
    value: 0,
  })
}

function rethrowStaff(err) {
  if (err instanceof StaffEditError) throw err
  if (err instanceof UryError && err.code === 'validation') throw new StaffEditError(err.message, 422, 'rejected')
  if (err instanceof UryError && err.code === 'forbidden') {
    throw new StaffEditError('Your POS login cannot change staff users.', 403, 'forbidden')
  }
  if (err instanceof UryError && err.code === 'not_found') {
    throw new StaffEditError('Staff user was not found in the POS.', 404, 'not_found')
  }
  throw err
}

export async function getUryStaffUser(tenant, userId) {
  const id = String(userId || '').trim().toLowerCase()
  try {
    await assertBranchUser(tenant, id)
    const doc = await loadUser(tenant, id)
    return publicStaffUser(doc, chosenRole(doc) || 'URY Cashier')
  } catch (err) {
    rethrowStaff(err)
  }
}

export async function createUryStaffUser(tenant, input) {
  const fields = normalizeStaffInput(input)
  if (fields.userId === tenant.integrationUser) throw new StaffEditError('This user cannot be changed.', 403, 'forbidden')
  try {
    let existing = null
    try {
      existing = await loadUser(tenant, fields.userId)
    } catch (err) {
      if (!(err instanceof StaffEditError && err.code === 'not_found') && !(err instanceof UryError && err.code === 'not_found')) {
        throw err
      }
    }
    if (existing) throw new StaffEditError('A user with this User ID already exists.', 409, 'exists')
    await tenant.client.post('frappe.client.insert', {
      doc: {
        doctype: 'User',
        email: fields.userId,
        first_name: fields.firstName,
        last_name: fields.lastName,
        send_welcome_email: 1,
        enabled: fields.enabled ? 1 : 0,
        roles: [{ role: fields.role }],
      },
    })
    await ensureBranchUser(tenant, fields.userId)
    await ensurePosUser(tenant, fields.userId)
    return publicStaffUser(
      { name: fields.userId, first_name: fields.firstName, last_name: fields.lastName, enabled: fields.enabled ? 1 : 0 },
      fields.role,
    )
  } catch (err) {
    rethrowStaff(err)
  }
}

/**
 * Removes the user from this restaurant, then calls the POS delete:
 *   POST frappe.desk.reportview.delete_items { doctype: "User", items: ["<user>"] }
 * If the user is still linked (an invoice, another branch), the POS refuses the
 * delete on HTTP 200. They are disabled instead.
 */
export async function deleteUryStaffUser(tenant, userId) {
  const id = String(userId || '').trim().toLowerCase()
  try {
    await assertBranchUser(tenant, id)
    const shared = await userOnAnotherBranch(tenant, id)
    await removePosUser(tenant, id)
    await removeBranchUser(tenant, id)
    if (shared) return { userId: id, outcome: 'removed' }
    try {
      const body = await tenant.client.post('frappe.desk.reportview.delete_items', {
        doctype: 'User',
        items: JSON.stringify([id]),
      })
      if (raisedFrappeMessages(body).length) {
        await disableStaffUser(tenant, id)
        return { userId: id, outcome: 'disabled' }
      }
      return { userId: id, outcome: 'deleted' }
    } catch (err) {
      if (!(err instanceof UryError) || !['validation', 'forbidden', 'not_found'].includes(err.code)) throw err
      if (err.code === 'not_found') return { userId: id, outcome: 'deleted' }
      try {
        await disableStaffUser(tenant, id)
        return { userId: id, outcome: 'disabled' }
      } catch (disableErr) {
        rethrowStaff(disableErr)
      }
    }
  } catch (err) {
    rethrowStaff(err)
  }
}

export async function updateUryStaffUser(tenant, userId, input) {
  const id = String(userId || '').trim().toLowerCase()
  const fields = normalizeStaffInput({ ...input, userId: id })
  try {
    await assertBranchUser(tenant, id)
    const doc = await loadUser(tenant, id)
    const kept = (doc.roles || []).filter((row) => row?.role && !STAFF_ROLES.includes(row.role))
    const current = (doc.roles || []).find((row) => row?.role === fields.role)
    doc.first_name = fields.firstName
    doc.last_name = fields.lastName
    doc.enabled = fields.enabled ? 1 : 0
    doc.send_welcome_email = 0
    doc.roles = current
      ? [...kept, current]
      : [...kept, { doctype: 'Has Role', parent: doc.name, parentfield: 'roles', parenttype: 'User', role: fields.role }]
    await tenant.client.post('frappe.client.save', { doc })
    await ensurePosUser(tenant, id)
    return publicStaffUser(doc, fields.role)
  } catch (err) {
    rethrowStaff(err)
  }
}
