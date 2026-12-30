import type { APIRequestContext } from '@playwright/test'
import { lexicalFromText } from '@portfolio/shared'
import { mcpOrigin } from './support/dev-vars'
import { expect, test } from './support/fixtures'
import { connectClient, mcpConfigured, rpc, toolFailed, toolText } from './support/mcp'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  type Tenant,
  tenantPage,
} from './support/tenants'

const DAY = '2031-05-14'

const MIDNIGHT = `${DAY}T00:00:00.000Z`

interface Answer {
  readonly operation?: string
  readonly doc?: { readonly id: number }
  readonly methodology?: { readonly title: string; readonly memberText: string } | null
  readonly rows?: readonly { readonly title?: string; readonly gain?: unknown }[]
}

const IMPORTED_ROWS = 100

interface Imported {
  readonly planKey?: string
  readonly counts: Readonly<Record<string, number>>
}

test.use({ trace: 'off' })

const FUND = {
  name: 'Fund',
  kind: 'etf',
  valuation: 'manual',
  quantity: 10,
  manualValue: { amount: 1200, currency: 'EUR' },
  costBasis: { amount: 1000, currency: 'EUR' },
}

/** Records a purchase and a sale, the sale twice, and reads what the holding then says. */
async function recordTrades(
  raw: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>,
  call: (name: string, args: Record<string, unknown>) => Promise<unknown>,
  tenant: Tenant,
  stranger: Tenant,
): Promise<void> {
  const holdingId = await createDoc(tenant.api, 'holdings', FUND)
  const theirs = await createDoc(stranger.api, 'holdings', FUND)
  const bought = {
    holdingId,
    type: 'buy',
    date: '2026-01-12',
    quantity: 10,
    amount: 1000,
    currency: 'EUR',
  }
  expect(toolText(await raw('record_transaction', bought))).toContain('Nothing was saved')
  await call('record_transaction', { ...bought, changesHolding: false })
  expect(await call('holding_return', { holdingId })).toMatchObject({
    return: { invested: 1000, unrealised: 200, total: 200 },
  })

  // The same sale sent twice takes the units off once.
  const sold = {
    ...bought,
    type: 'sell',
    date: '2026-06-01',
    quantity: 4,
    amount: 500,
    changesHolding: true,
    requestId: 'e2e-sale-0001',
  }
  expect(await call('record_transaction', sold)).toMatchObject({ operation: 'created' })
  const again = await call('record_transaction', sold)
  expect(again).toMatchObject({ operation: 'already-created' })
  expect(again).not.toHaveProperty('warnings')
  const held = await tenant.api.get(`/api/holdings/${holdingId}?depth=0`)
  expect(await held.json()).toMatchObject({ quantity: 6, costBasis: { amount: 600 } })
  expect(await call('holding_return', { holdingId })).toMatchObject({
    return: null,
    note: expect.stringContaining('before its last trade'),
  })
  expect(await call('list_transactions', { holdingId })).toMatchObject({
    total: 2,
    rows: [{ type: 'sell' }, { type: 'buy' }],
  })

  const reached = { ...sold, holdingId: theirs, requestId: 'e2e-not-mine' }
  expect(
    toolFailed(await raw('record_transaction', reached)),
    'a trade reached another ledger',
  ).toBe(true)
  expect(toolText(await raw('holding_return', { holdingId: theirs }))).toContain('no holding')
}

test('an assistant keeps the calendar, the log, the checklist and the trades the member sees', async ({
  browser,
  playwright,
}) => {
  // biome-ignore lint/suspicious/noSkippedTests: no MCP_DEV_URL means no deployed worker
  test.skip(!mcpConfigured(), 'MCP_DEV_URL is not in apps/web/.dev.vars.')
  const owner = await ownerContext(playwright)
  const mcp: APIRequestContext = await playwright.request.newContext({ baseURL: mcpOrigin() })
  const tenants: Tenant[] = []
  try {
    const tenant = await createTenant(playwright, owner, 'records', String(Date.now()))
    tenants.push(tenant)
    const stranger = await createTenant(playwright, owner, 'stranger', String(Date.now()))
    tenants.push(stranger)
    const company = `${tenant.marker} research`
    const id = await createDoc(tenant.api, 'research', {
      company,
      status: 'owned',
      updates: [{ date: '2031-01-02T00:00:00.000Z', note: 'Opened the position.' }],
      checklistItems: [
        { key: 'moat', label: 'Durable moat', checked: false },
        { key: 'debt', label: 'Low debt', checked: true, note: 'Net cash.' },
      ],
    })
    const theirs = await createDoc(stranger.api, 'research', {
      company: `${stranger.marker} research`,
      status: 'owned',
    })
    await createDoc(tenant.api, 'policies', {
      title: 'House rules',
      status: 'current',
      body: lexicalFromText('Never average down.'),
    })
    await createDoc(tenant.api, 'holdings', {
      name: `${tenant.marker} flat`,
      kind: 'real-estate',
      valuation: 'manual',
      quantity: 1,
      manualValue: { amount: 120_000, currency: 'EUR' },
      costBasis: { amount: 100_000, currency: 'EUR' },
    })

    const page = await tenantPage(browser, tenant)
    const { accessToken } = await connectClient(page, mcp, 'Records client', 'read-write')
    const raw = (name: string, args: Record<string, unknown>) =>
      rpc(mcp, accessToken, 'tools/call', { name, arguments: args })
    const call = async (name: string, args: Record<string, unknown> = {}): Promise<Answer> => {
      const result = await raw(name, args)
      expect(toolFailed(result), `${name}: ${toolText(result)}`).toBe(false)
      return JSON.parse(toolText(result)) as Answer
    }

    expect((await call('get_methodology')).methodology).toMatchObject({
      title: 'House rules',
      memberText: 'Never average down.',
    })
    expect((await call('list_holdings')).rows?.[0]?.gain).toEqual({
      amount: 20_000,
      currency: 'EUR',
      pct: 20,
    })

    const entry = { id, note: 'Orders beat the plan.', date: DAY, priceAtUpdate: 710.5 }
    expect((await call('log_research_update', entry)).operation).toBe('updated')
    expect((await call('log_research_update', entry)).operation).toBe('already-created')
    await call('answer_checklist', {
      id,
      items: [{ key: 'moat', checked: true, note: 'Sole supplier.' }],
    })
    const stored = (await (await tenant.api.get(`/api/research/${id}?depth=0`)).json()) as unknown
    expect(stored).toMatchObject({
      updates: [
        { note: 'Opened the position.' },
        { date: MIDNIGHT, note: 'Orders beat the plan.', priceAtUpdate: 710.5 },
      ],
      checklistItems: [
        { key: 'moat', checked: true, note: 'Sole supplier.' },
        { key: 'debt', checked: true, note: 'Net cash.' },
      ],
    })

    const event = {
      title: 'Results day',
      date: DAY,
      type: 'earnings',
      researchId: id,
      requestId: `e2e-${DAY}`,
    }
    const unlinked = await raw('upsert_calendar_event', {
      title: 'Unlinked',
      date: DAY,
      type: 'earnings',
    })
    expect(toolText(unlinked)).toContain('link a holding or a research note')
    const created = await call('upsert_calendar_event', event)
    expect(created.operation).toBe('created')
    const again = await call('upsert_calendar_event', event)
    expect(again).toMatchObject({ operation: 'already-created', doc: { id: created.doc?.id } })
    expect((await call('list_calendar', { from: DAY, to: DAY })).rows).toHaveLength(1)
    await call('upsert_calendar_event', { id: created.doc?.id, done: true })
    expect((await call('list_calendar', { from: DAY, to: DAY })).rows).toHaveLength(0)

    await call('set_allocation_targets', { targets: { equities: 60, bonds: 40 } })
    expect(await call('set_allocation_targets', { targets: null })).toMatchObject({
      doc: { targets: null },
      previousTargets: { equities: 60, bonds: 40 },
    })

    for (const [name, args] of [
      ['log_research_update', { id: theirs, note: 'Not mine.', date: DAY }],
      ['answer_checklist', { id: theirs, items: [{ key: 'moat', checked: true }] }],
      [
        'upsert_calendar_event',
        { ...event, title: 'Not mine', requestId: 'e2e-not-mine', researchId: theirs },
      ],
    ] as const) {
      const refused = await raw(name, args)
      expect(toolFailed(refused), `${name} reached another ledger`).toBe(true)
      expect(toolText(refused), 'refused for its shape').not.toContain('validation')
    }

    await recordTrades(raw, call, tenant, stranger)

    await page.goto(`/research/${id}`)
    await expect(page.getByText('Orders beat the plan.')).toBeVisible()
    await expect(page.getByText('Sole supplier.')).toBeVisible()
    await page.context().close()
  } finally {
    await mcp.dispose()
    for (const tenant of tenants) {
      await destroyTenant(owner, tenant)
    }
    await owner.dispose()
  }
})

test('an assistant imports a full statement after a preview, and can repeat it', async ({
  browser,
  playwright,
}) => {
  // biome-ignore lint/suspicious/noSkippedTests: no MCP_DEV_URL means no deployed worker
  test.skip(!mcpConfigured(), 'MCP_DEV_URL is not in apps/web/.dev.vars.')
  test.slow()
  const owner = await ownerContext(playwright)
  const mcp: APIRequestContext = await playwright.request.newContext({ baseURL: mcpOrigin() })
  const tenants: Tenant[] = []
  try {
    const tenant = await createTenant(playwright, owner, 'import', String(Date.now()))
    tenants.push(tenant)
    const accountId = await createDoc(tenant.api, 'accounts', {
      name: `${tenant.marker} broker`,
      type: 'broker',
      currency: 'EUR',
    })
    const byHand = { account: accountId, kind: 'cash', valuation: 'manual', quantity: 1 }
    const cashId = await createDoc(tenant.api, 'holdings', {
      ...byHand,
      name: 'Cash',
      manualValue: { amount: 10, currency: 'EUR' },
    })
    const kept = await createDoc(tenant.api, 'holdings', {
      ...byHand,
      name: 'Kept',
      manualValue: { amount: 5, currency: 'EUR' },
    })
    const rows = [
      { name: 'cash', manualValue: { amount: 250, currency: 'EUR' } },
      { symbol: 'AAPL', quantity: 3 },
      ...Array.from({ length: IMPORTED_ROWS - 2 }, (_, index) => ({
        name: `Position ${index}`,
        quantity: index,
        manualValue: { amount: index * 10, currency: 'RON' },
      })),
    ]
    const page = await tenantPage(browser, tenant)
    const { accessToken } = await connectClient(page, mcp, 'Import client', 'read-write')
    const send = (args: Record<string, unknown>) =>
      rpc(mcp, accessToken, 'tools/call', {
        name: 'import_holdings',
        arguments: { accountId, rows, ...args },
      })
    const imported = async (args: Record<string, unknown> = {}): Promise<Imported> => {
      const result = await send(args)
      expect(toolFailed(result), toolText(result)).toBe(false)
      return JSON.parse(toolText(result)) as Imported
    }
    const held = async (): Promise<number> => {
      const found = await tenant.api.get('/api/holdings?depth=0&limit=1')
      return ((await found.json()) as { totalDocs: number }).totalDocs
    }

    const preview = await imported()
    expect(preview).toMatchObject({
      saved: false,
      counts: { create: IMPORTED_ROWS - 1, update: 1, unchanged: 0, problem: 0 },
      notListed: [{ id: kept, name: 'Kept' }],
    })
    expect(await held()).toBe(2)

    // The same save sent twice at once, as by a client that gave up waiting for the first.
    const saves = await Promise.all([1, 2].map(() => send({ planKey: preview.planKey })))
    expect(saves.some((save) => !toolFailed(save) && toolText(save).includes('are saved'))).toBe(
      true,
    )
    expect(await held()).toBe(IMPORTED_ROWS + 1)
    expect(await (await tenant.api.get(`/api/holdings/${cashId}?depth=0`)).json()).toMatchObject({
      name: 'Cash',
      manualValue: { amount: 250, currency: 'EUR' },
    })

    const stale = await send({ planKey: preview.planKey })
    expect(toolFailed(stale)).toBe(true)
    expect(toolText(stale)).toContain('Preview the import again')
    expect((await imported()).counts).toMatchObject({ unchanged: IMPORTED_ROWS, create: 0 })
    await page.context().close()
  } finally {
    await mcp.dispose()
    for (const tenant of tenants) {
      await destroyTenant(owner, tenant)
    }
    await owner.dispose()
  }
})

test('an assistant records years of trades after a preview, and the holding stays as it is', async ({
  browser,
  playwright,
}) => {
  // biome-ignore lint/suspicious/noSkippedTests: no MCP_DEV_URL means no deployed worker
  test.skip(!mcpConfigured(), 'MCP_DEV_URL is not in apps/web/.dev.vars.')
  test.slow()
  const owner = await ownerContext(playwright)
  const mcp: APIRequestContext = await playwright.request.newContext({ baseURL: mcpOrigin() })
  const tenants: Tenant[] = []
  try {
    const tenant = await createTenant(playwright, owner, 'history', String(Date.now()))
    tenants.push(tenant)
    const bought = 60
    const holdingId = await createDoc(tenant.api, 'holdings', { ...FUND, quantity: bought })
    const rows = Array.from({ length: bought }, (_, index) => ({
      holdingId,
      type: 'buy',
      date: `${2020 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}-05`,
      quantity: 1,
      amount: 10 + index,
      currency: 'EUR',
    }))
    const page = await tenantPage(browser, tenant)
    // The tests above removed their accounts, so the next key gets the number of theirs, and with it
    // what is left of its requests for this minute. This one takes that number.
    await connectClient(page, mcp, 'Earlier client', 'read')
    const { accessToken } = await connectClient(page, mcp, 'History client', 'read-write')
    const send = async (args: Record<string, unknown> = {}): Promise<Imported> => {
      const result = await rpc(mcp, accessToken, 'tools/call', {
        name: 'import_transactions',
        arguments: { rows, ...args },
      })
      expect(toolFailed(result), toolText(result)).toBe(false)
      return JSON.parse(toolText(result)) as Imported
    }
    const recorded = async (): Promise<number> => {
      const found = await tenant.api.get('/api/transactions?depth=0&limit=1')
      return ((await found.json()) as { totalDocs: number }).totalDocs
    }

    const preview = await send()
    expect(preview).toMatchObject({
      saved: false,
      counts: { new: bought, alreadyRecorded: 0, problem: 0 },
      holdings: [{ holdingId, newTransactions: bought, returnKnown: true }],
    })
    expect(await recorded()).toBe(0)

    // The same save sent twice at once, as by a client that gave up waiting for the first.
    await Promise.all([1, 2].map(() => send({ planKey: preview.planKey })))
    expect(await recorded()).toBe(bought)
    expect((await send()).counts).toMatchObject({ new: 0, alreadyRecorded: bought })

    const held = await tenant.api.get(`/api/holdings/${holdingId}?depth=0`)
    expect(await held.json()).toMatchObject({ quantity: bought, costBasis: { amount: 1000 } })
    await page.goto(`/holdings/${holdingId}/transactions`)
    await expect(page.locator('main')).toContainText(/return per year/i)
    await page.context().close()
  } finally {
    await mcp.dispose()
    for (const tenant of tenants) {
      await destroyTenant(owner, tenant)
    }
    await owner.dispose()
  }
})
