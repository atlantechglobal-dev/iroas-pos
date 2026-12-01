import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const tmpDb = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'iroas-branches-')), 'test.db')
let db
let tenantMod
let branchesMod
let ids

before(async () => {
  Object.assign(process.env, { NODE_ENV: 'test', DB_PATH: tmpDb, JWT_SECRET: 'test-jwt-secret' })
  ;({ db } = await import('../src/infra/db.js'))
  tenantMod = await import('../src/integrations/ury/uryTenant.js')
  branchesMod = await import('../src/integrations/ury/uryBranches.js')
  const { sealSecret } = await import('../src/services/secretBox.js')
  const owner = (n) => Number(db.prepare(`INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, 'x', 'owner')`).run(n, `${n}@t.local`).lastInsertRowid)
  const resto = (o, n) => Number(db.prepare(`INSERT INTO restaurants (owner_id, name, status) VALUES (?, ?, 'live')`).run(o, n).lastInsertRowid)
  ids = { a: resto(owner('a'), 'A'), b: resto(owner('b'), 'B') }
  for (const [key, id] of Object.entries(ids)) {
    db.prepare(
      `INSERT INTO restaurant_integrations (restaurant_id, provider, external_restaurant, ury_branch, ury_pos_profile, credential_ref, status)
       VALUES (?, 'ury', ?, ?, ?, ?, 'active')`,
    ).run(id, `Resto ${key}`, `Branch ${key}`, `Profile ${key}`, `TENANT_${key.toUpperCase()}`)
  }
  ids.branchA = Number(
    db
      .prepare(
        `INSERT INTO restaurant_branches (restaurant_id, label, ury_branch, external_restaurant, ury_pos_profile, warehouses_json, integration_user, credential_enc)
         VALUES (?, 'Sandton', 'Sandton', 'Resto a - Sandton', 'Sandton Profile', '["Sandton Kitchen - X"]', 'ury-sandton@x', ?)`,
      )
      .run(ids.a, sealSecret({ apiKey: 'k', apiSecret: 's' })).lastInsertRowid,
  )
})

test('another restaurant cannot use a branch id that is not its own', async () => {
  await assert.rejects(() => tenantMod.resolveUryTenant(ids.b, ids.branchA), (err) => err.code === 'branch_not_found')
})

test('branch list shows the main branch first, then extra branches', () => {
  const list = branchesMod.listBranches(ids.a)
  assert.deepEqual(list.map((b) => [b.key, b.label, b.primary]), [['main', 'Branch a', true], [String(ids.branchA), 'Sandton', false]])
  assert.equal(branchesMod.listBranches(ids.b).length, 1)
})

test('X-IROAS-Branch header: main/blank/garbage mean the primary branch', () => {
  const req = (value) => ({ get: (name) => (name === 'x-iroas-branch' ? value : undefined) })
  assert.equal(branchesMod.requestBranchId(req('main')), null)
  assert.equal(branchesMod.requestBranchId(req('')), null)
  assert.equal(branchesMod.requestBranchId(req('abc')), null)
  assert.equal(branchesMod.requestBranchId(req('-3')), null)
  assert.equal(branchesMod.requestBranchId(req(String(ids.branchA))), ids.branchA)
})
