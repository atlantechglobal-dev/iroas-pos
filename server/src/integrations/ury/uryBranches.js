// Branches of a restaurant: the primary URY mapping plus restaurant_branches rows.
// New branches are created in URY by iroas_ury_ext.api.branches.provision_branch,
// called with the primary branch's login; the new branch's own login is sealed here.

import { db } from '../../infra/db.js'
import { sealSecret } from '../../services/secretBox.js'
import { PosEditError, cleanText, rethrowPosEdit } from './posEditError.js'
import { getUryIntegration, invalidateUryTenant, listBranchRows, resolveUryTenant } from './uryTenant.js'

export function listBranches(restaurantId) {
  const primary = getUryIntegration(restaurantId)
  if (!primary || primary.status !== 'active') return []
  return [
    { id: null, key: 'main', label: primary.ury_branch, branch: primary.ury_branch, restaurant: primary.external_restaurant, primary: true },
    ...listBranchRows(restaurantId).map((row) => ({
      id: row.id,
      key: String(row.id),
      label: row.label,
      branch: row.ury_branch,
      restaurant: row.external_restaurant,
      primary: false,
      createdAt: row.created_at,
    })),
  ]
}

/** input: { name, taxId, copyMenu, address: { address_line1, city, state, pincode, phone } } */
export async function createBranch(restaurantId, input = {}) {
  const name = cleanText(input.name, 60)
  if (name.length < 2) throw new PosEditError('name_required', 'Enter the branch name.')
  if (!/^[\p{L}\p{N} &'().,-]+$/u.test(name)) throw new PosEditError('invalid_name', 'Use letters, numbers and spaces for the branch name.')
  if (listBranches(restaurantId).some((b) => b.label.toLowerCase() === name.toLowerCase())) {
    throw new PosEditError('branch_exists', 'You already have a branch with this name.', { status: 409 })
  }
  const address = {}
  for (const field of ['address_line1', 'address_line2', 'city', 'state', 'pincode', 'phone']) {
    const value = cleanText(input.address?.[field], 200)
    if (value) address[field] = value
  }

  const primary = await resolveUryTenant(restaurantId)
  let created
  try {
    created = (
      await primary.client.post('iroas_ury_ext.api.branches.provision_branch', {
        branch_name: name,
        address: JSON.stringify(address),
        tax_id: cleanText(input.taxId, 40),
        copy_menu: input.copyMenu === false ? 0 : 1,
      })
    )?.message
  } catch (err) {
    rethrowPosEdit(err, 'Your POS login cannot create branches. Please contact IROAS support.')
  }
  if (!created?.apiKey || !created?.apiSecret || !created?.branch) {
    throw new PosEditError('provision_failed', 'The POS did not finish creating the branch. Please contact IROAS support.', { status: 502 })
  }

  db.prepare(
    `INSERT INTO restaurant_branches (restaurant_id, label, ury_branch, external_restaurant, ury_pos_profile, warehouses_json, integration_user, credential_enc)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    restaurantId,
    name,
    created.branch,
    created.restaurant,
    created.posProfile,
    JSON.stringify(created.warehouses || []),
    created.user,
    sealSecret({ apiKey: created.apiKey, apiSecret: created.apiSecret }),
  )
  invalidateUryTenant(restaurantId)
  return listBranches(restaurantId)
}

/** Branch id from the X-IROAS-Branch header ("main"/empty = primary). Unknown ids fail in resolveUryTenant. */
export function requestBranchId(req) {
  const raw = String(req.get?.('x-iroas-branch') || '').trim()
  if (!raw || raw === 'main') return null
  const id = Number(raw)
  return Number.isInteger(id) && id > 0 ? id : null
}
