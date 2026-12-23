import type { APIRequestContext } from '@playwright/test'
import { expect, test } from './support/fixtures'
import { tinyPdf } from './support/pdf'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
} from './support/tenants'

const READABLE_COLLECTIONS = [
  'accounts',
  'holdings',
  'tags',
  'research',
  'artifacts',
  'events',
  'policies',
  'checklist-templates',
  'user-settings',
] as const

const VERSIONED_COLLECTIONS = ['holdings', 'research', 'policies'] as const

const FURNISHED_COLLECTIONS: ReadonlySet<string> = new Set([
  'accounts',
  'holdings',
  'tags',
  'research',
  'artifacts',
  'events',
  'policies',
  'checklist-templates',
])

interface Estate {
  readonly account: number
  readonly tag: number
  readonly research: number
  readonly template: number
  readonly policy: number
  readonly holding: number
  readonly artifact: number
  readonly filename: string
}

async function uploadArtifact(tenant: Tenant, research: number): Promise<[number, string]> {
  const filename = `${tenant.marker}.pdf`
  const response = await tenant.api.post('/api/artifacts', {
    multipart: {
      file: { name: filename, mimeType: 'application/pdf', buffer: tinyPdf(tenant.marker) },
      _payload: JSON.stringify({ type: 'other', research, notes: tenant.marker }),
    },
  })
  expect(
    response.ok(),
    `artifact upload answered ${response.status()}: ${await response.text()}`,
  ).toBe(true)
  const { doc } = (await response.json()) as { doc: { id: number; filename: string } }
  expect(typeof doc.id, 'artifact upload returned no id').toBe('number')
  return [doc.id, doc.filename]
}

async function furnish(tenant: Tenant): Promise<Estate> {
  const account = await createDoc(tenant.api, 'accounts', {
    name: `${tenant.marker} account`,
    type: 'broker',
    currency: 'EUR',
  })
  const tag = await createDoc(tenant.api, 'tags', { name: `${tenant.marker} tag` })
  const template = await createDoc(tenant.api, 'checklist-templates', {
    name: `${tenant.marker} checklist`,
    items: [{ key: 'durableMoat', label: `${tenant.marker} durable moat` }],
  })
  const research = await createDoc(tenant.api, 'research', {
    company: `${tenant.marker} company`,
    status: 'watchlist',
    tags: [tag],
    checklistTemplate: template,
    checklistItems: [{ key: 'durableMoat', label: `${tenant.marker} durable moat`, checked: true }],
  })
  const holding = await createDoc(tenant.api, 'holdings', {
    name: `${tenant.marker} holding`,
    account,
    kind: 'stock',
    valuation: 'manual',
    quantity: 1,
    manualValue: { amount: 1000, currency: 'EUR' },
  })
  await createDoc(tenant.api, 'events', {
    title: `${tenant.marker} event`,
    date: '2026-09-01T00:00:00.000Z',
    type: 'custom',
  })
  const policy = await createDoc(tenant.api, 'policies', { title: `${tenant.marker} policy` })
  const [artifact, filename] = await uploadArtifact(tenant, research)
  return { account, tag, research, template, policy, holding, artifact, filename }
}

interface World {
  readonly owner: APIRequestContext
  readonly alice: Tenant
  readonly bob: Tenant
  readonly aliceEstate: Estate
  readonly bobEstate: Estate
}

let built: World | undefined

const world = (): World => {
  if (built === undefined) {
    throw new Error('the two tenants were never created')
  }
  return built
}

test.describe.configure({ mode: 'serial' })

test.describe('two tenants', () => {
  test.beforeAll(async ({ playwright }) => {
    const run = String(Date.now())
    const owner = await ownerContext(playwright)
    const alice = await createTenant(playwright, owner, 'alice', run)
    const bob = await createTenant(playwright, owner, 'bob', run)
    built = {
      owner,
      alice,
      bob,
      aliceEstate: await furnish(alice),
      bobEstate: await furnish(bob),
    }
  })

  test.afterAll(async () => {
    if (built === undefined) {
      return
    }
    await destroyTenant(built.owner, built.alice)
    await destroyTenant(built.owner, built.bob)
    await built.owner.dispose()
  })

  test('a list request never returns, or even mentions, the other tenant', async () => {
    for (const collection of READABLE_COLLECTIONS) {
      const response = await world().alice.api.get(`/api/${collection}?depth=2&limit=200`)
      expect(response.ok(), `${collection} answered ${response.status()} for alice`).toBe(true)
      const body = await response.text()
      expect(body, `${collection} at depth=2 leaked bob's rows to alice`).not.toContain(
        world().bob.marker,
      )
      expect(body, `${collection} at depth=2 leaked bob's address to alice`).not.toContain(
        world().bob.email,
      )
      if (FURNISHED_COLLECTIONS.has(collection)) {
        expect(body, `${collection} did not return alice's own rows`).toContain(
          world().alice.marker,
        )
      }
    }
  })

  test('a settings request returns the one row the member owns', async () => {
    const { alice } = world()
    const response = await alice.api.get('/api/user-settings?depth=2&limit=200')
    expect(response.ok(), `user-settings answered ${response.status()}`).toBe(true)
    const { docs } = (await response.json()) as {
      docs: readonly { owner: number | { id: number } }[]
    }
    expect(docs.map(({ owner }) => (typeof owner === 'number' ? owner : owner.id))).toEqual([
      alice.id,
    ])
  })

  test("the versions endpoint returns the member's versions and none of the other tenant's", async () => {
    for (const collection of VERSIONED_COLLECTIONS) {
      const path = `/api/${collection}/versions?depth=2&limit=200`
      const response = await world().alice.api.get(path)
      expect(response.ok(), `${collection}/versions answered ${response.status()}`).toBe(true)
      const body = await response.text()
      expect(body, `${collection}/versions leaked bob's rows to alice`).not.toContain(
        world().bob.marker,
      )
      expect(body, `${collection}/versions leaked bob's address to alice`).not.toContain(
        world().bob.email,
      )
      expect(body, `${collection}/versions did not return alice's own rows`).toContain(
        world().alice.marker,
      )
    }
  })

  test("reading another tenant's document by id is a 404", async () => {
    for (const [collection, id] of [
      ['accounts', world().aliceEstate.account],
      ['tags', world().aliceEstate.tag],
      ['research', world().aliceEstate.research],
      ['checklist-templates', world().aliceEstate.template],
      ['policies', world().aliceEstate.policy],
      ['holdings', world().aliceEstate.holding],
      ['artifacts', world().aliceEstate.artifact],
    ] as const) {
      const response = await world().bob.api.get(`/api/${collection}/${id}?depth=2`)
      expect(response.status(), `${collection}/${id} was readable by bob`).toBe(404)
      expect(await response.text()).not.toContain(world().alice.marker)
    }
  })

  test("asking for the versions of another tenant's document returns none", async () => {
    const { policy } = world().aliceEstate
    const response = await world().bob.api.get(
      `/api/policies/versions?depth=1&limit=100&where[parent][equals]=${policy}`,
    )
    expect(response.ok(), `policies/versions answered ${response.status()}`).toBe(true)
    expect(((await response.json()) as { docs: readonly unknown[] }).docs).toEqual([])
  })

  test("updating or deleting another tenant's document changes nothing", async () => {
    const { account, template } = world().aliceEstate
    const renamed = await world().bob.api.patch(`/api/checklist-templates/${template}`, {
      data: { name: 'taken over by bob' },
    })
    expect([403, 404], `bob's PATCH answered ${renamed.status()}`).toContain(renamed.status())

    const patched = await world().bob.api.patch(`/api/accounts/${account}`, {
      data: { name: 'taken over by bob' },
    })
    expect([403, 404], `bob's PATCH answered ${patched.status()}`).toContain(patched.status())

    const removed = await world().bob.api.delete(`/api/accounts/${account}`)
    expect([403, 404], `bob's DELETE answered ${removed.status()}`).toContain(removed.status())

    const survivor = await world().alice.api.get(`/api/accounts/${account}?depth=0`)
    expect(survivor.ok(), "alice's account did not survive bob's attempt").toBe(true)
    const doc = (await survivor.json()) as { name?: string; owner?: unknown }
    expect(doc.name).toBe(`${world().alice.marker} account`)
    expect(doc.owner).toBe(world().alice.id)
  })

  test('a forged owner is ignored on create and on update', async () => {
    const forged = await createDoc(world().bob.api, 'tags', {
      name: `${world().bob.marker} forged`,
      owner: world().alice.id,
    })
    const created = await world().bob.api.get(`/api/tags/${forged}?depth=0`)
    expect(created.ok()).toBe(true)
    expect((await created.json())['owner'], 'a member set owner on create').toBe(world().bob.id)

    const reassigned = await world().bob.api.patch(`/api/tags/${forged}`, {
      data: { owner: world().alice.id },
    })
    expect(reassigned.ok(), `reassigning owner answered ${reassigned.status()}`).toBe(true)
    const after = await world().bob.api.get(`/api/tags/${forged}?depth=0`)
    expect((await after.json())['owner'], 'a member moved a row to another tenant').toBe(
      world().bob.id,
    )
  })

  test("a reference to another tenant's row is refused at write time", async () => {
    const response = await world().bob.api.post('/api/research', {
      data: {
        company: `${world().bob.marker} borrowed`,
        status: 'watchlist',
        tags: [world().aliceEstate.tag],
      },
    })
    expect(response.ok(), 'bob attached alice’s tag to his own note').toBe(false)
    expect(response.status()).toBeLessThan(500)
  })

  test("a holding cannot be filed into another tenant's account", async () => {
    const created = await world().bob.api.post('/api/holdings', {
      data: {
        name: `${world().bob.marker} borrowed account`,
        account: world().aliceEstate.account,
        kind: 'stock',
        valuation: 'manual',
        quantity: 1,
        manualValue: { amount: 1000, currency: 'EUR' },
      },
    })
    expect(created.ok(), 'bob filed a holding into alice’s account').toBe(false)
    expect(created.status()).toBeLessThan(500)

    const moved = await world().bob.api.patch(`/api/holdings/${world().bobEstate.holding}`, {
      data: { account: world().aliceEstate.account },
    })
    expect(moved.ok(), 'bob moved his own holding into alice’s account').toBe(false)
    expect(moved.status()).toBeLessThan(500)
  })

  test("the owner's own research page shows neither tenant, only the owner's notes", async ({
    page,
  }) => {
    await page.goto('/research')
    await expect(page.getByRole('heading', { level: 1, name: 'Research' })).toBeVisible()
    const rows = page.getByRole('table', { name: 'Research notes' }).locator('tbody tr')
    await expect(rows.first()).toBeVisible()

    const rendered = await page.content()
    expect(rendered, "the owner's research page leaked alice").not.toContain(world().alice.marker)
    expect(rendered, "the owner's research page leaked bob").not.toContain(world().bob.marker)
  })

  test("another tenant's artifact file is refused", async () => {
    const path = `/api/artifacts/file/${encodeURIComponent(world().aliceEstate.filename)}`

    const mine = await world().alice.api.get(path)
    expect(mine.status(), 'alice could not read her own artifact file').toBe(200)

    const theirs = await world().bob.api.get(path)
    expect([403, 404], `bob's file read answered ${theirs.status()}`).toContain(theirs.status())
    expect((await theirs.body()).length, "bob received alice's file bytes").toBeLessThan(
      (await mine.body()).length,
    )
  })
})
