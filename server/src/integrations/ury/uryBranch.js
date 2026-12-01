// The mapped branch: Branch, its URY Restaurant, POS Profile, and the restaurant's Address.

import { UryError } from './uryClient.js'
import { PosEditError, cleanText, rethrowPosEdit } from './posEditError.js'

const SYSTEM_USERS = new Set(['Administrator', 'Guest'])
const ADDRESS_FIELDS = ['address_line1', 'address_line2', 'city', 'state', 'pincode', 'country', 'phone', 'email_id']

async function optional(fn, fallback) {
  try {
    return await fn()
  } catch (err) {
    if (err instanceof UryError && (err.code === 'forbidden' || err.code === 'not_found')) return fallback
    throw err
  }
}

export async function getUryBranch(tenant) {
  const { client } = tenant
  const [branch, restaurant, profile] = await Promise.all([
    client.getDoc('Branch', tenant.branch).then((b) => b.docs[0]),
    client.getDoc('URY Restaurant', tenant.uryRestaurant).then((b) => b.docs[0]),
    client.getDoc('POS Profile', tenant.posProfile).then((b) => b.docs[0]),
  ])
  const [address, tables, menus, rooms] = await Promise.all([
    restaurant.address ? optional(() => client.getDoc('Address', restaurant.address).then((b) => b.docs[0]), null) : null,
    optional(() => client.getList('URY Table', { fields: ['name'], filters: { restaurant: tenant.uryRestaurant }, limit: 500 }), []),
    optional(() => client.getList('URY Menu', { fields: ['name', 'enabled'], filters: { branch: tenant.branch }, limit: 50 }), []),
    optional(() => client.getList('URY Room', { fields: ['name'], filters: { branch: tenant.branch }, limit: 50 }), []),
  ])
  const staff = new Set(
    (branch.user || [])
      .map((row) => row.user)
      .filter((user) => user && !SYSTEM_USERS.has(user) && user !== tenant.integrationUser && !/^iroas-integration/i.test(user)),
  )
  return {
    branch: branch.branch || branch.name,
    company: branch.company || restaurant.company || '',
    restaurant: restaurant.name,
    posProfile: profile.name,
    warehouse: profile.warehouse || '',
    currency: profile.currency || '',
    activeMenu: restaurant.active_menu || '',
    defaultRoom: restaurant.default_room || '',
    invoicePrefix: restaurant.invoice_series_prefix || '',
    taxId: restaurant.tax_id || '',
    counts: {
      tables: tables.length,
      staff: staff.size,
      menus: menus.length,
      rooms: rooms.length,
      paymentModes: (profile.payments || []).length,
    },
    address: Object.fromEntries(ADDRESS_FIELDS.map((field) => [field, address?.[field] || ''])),
    hasAddress: Boolean(address),
  }
}

/** input: { taxId, address: { address_line1, … } } */
export async function updateUryBranch(tenant, input = {}) {
  const taxId = cleanText(input.taxId, 40)
  const changes = {}
  for (const field of ADDRESS_FIELDS) {
    if (input.address?.[field] !== undefined) changes[field] = cleanText(input.address[field], field === 'email_id' ? 140 : 200)
  }
  if (changes.email_id && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(changes.email_id)) {
    throw new PosEditError('invalid_email', 'Enter a valid email address.')
  }
  if (Object.keys(changes).length && !changes.address_line1 && changes.address_line1 !== undefined) {
    throw new PosEditError('address_required', 'Enter the street address.')
  }

  try {
    const restaurant = (await tenant.client.getDoc('URY Restaurant', tenant.uryRestaurant)).docs[0]
    if (input.taxId !== undefined && taxId !== (restaurant.tax_id || '')) {
      await tenant.client.post('frappe.client.set_value', {
        doctype: 'URY Restaurant',
        name: restaurant.name,
        fieldname: 'tax_id',
        value: taxId,
      })
    }
    if (Object.keys(changes).length) {
      if (restaurant.address) {
        await tenant.client.post('frappe.client.set_value', { doctype: 'Address', name: restaurant.address, fieldname: changes })
      } else {
        const inserted = await tenant.client.post('frappe.client.insert', {
          doc: {
            doctype: 'Address',
            address_title: restaurant.name,
            address_type: 'Office',
            country: changes.country || 'South Africa',
            city: changes.city || '-',
            ...changes,
          },
        })
        await tenant.client.post('frappe.client.set_value', {
          doctype: 'URY Restaurant',
          name: restaurant.name,
          fieldname: 'address',
          value: inserted?.message?.name,
        })
      }
    }
  } catch (err) {
    rethrowPosEdit(err, 'Your POS login cannot change branch details.')
  }
  return getUryBranch(tenant)
}
