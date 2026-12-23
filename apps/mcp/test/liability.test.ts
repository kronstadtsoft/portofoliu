import { describe, expect, it } from 'vitest'
import { fakeCms, page, written } from './fakes/cms'
import { called, grantedServer, KEY, toolsAnswering } from './fakes/server'

const mortgage = (over: Record<string, unknown> = {}) => ({
  id: 21,
  name: 'Mortgage on the flat',
  account: null,
  kind: 'liability',
  valuation: 'manual',
  lifecycle: 'active',
  lifecycleChangedAt: null,
  symbol: null,
  quantity: 1,
  manualValue: { amount: 60_000, currency: 'EUR', asOf: '2026-08-01T00:00:00.000Z' },
  closedAt: null,
  ...over,
})

const kindArg = (): { description?: string; enum?: string[] } => {
  const server = grantedServer(fakeCms(() => page([])).fetcher, {
    key: KEY,
    keyId: 1,
    scope: 'read-write',
  })
  const schema = server.toolInputSchemaJson('upsert_holding') as {
    properties: { kind: { description?: string; enum?: string[] } }
  }

  return schema.properties.kind
}

describe('upsert_holding offers liability as a kind', () => {
  it('carries it in the enum, alongside the asset kinds', () => {
    expect(kindArg().enum).toContain('liability')
  })

  it('sends the kind straight through as the field the CMS names', async () => {
    const { cms, tools } = toolsAnswering(() => written(mortgage()))

    await called(tools, 'upsert_holding', {
      name: 'Mortgage on the flat',
      kind: 'liability',
      valuation: 'manual',
      manualValue: { amount: 60_000, currency: 'EUR' },
    })

    expect(cms.calls[0]?.method).toBe('POST')
    expect(cms.calls[0]?.body).toMatchObject({
      kind: 'liability',
      valuation: 'manual',
      manualValue: { amount: 60_000, currency: 'EUR' },
    })
  })
})
