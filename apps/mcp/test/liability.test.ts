import { describe, expect, it } from 'vitest'
import { serverWithGrant } from '../src/server'
import { fakeCms, page, written } from './fakes/cms'
import { called, KEY, toolsAnswering } from './fakes/server'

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

const descriptionOf = (name: string) =>
  toolsAnswering(() => page([])).tools.get(name)?.description ?? ''

const kindArg = (): { description?: string; enum?: string[] } => {
  const server = serverWithGrant(fakeCms(() => page([])).fetcher, {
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

  it('states the sign convention on the argument itself', () => {
    const described = kindArg().description ?? ''

    expect(described).toContain('money owed')
    expect(described).toContain('positive')
    expect(described).toContain('subtracted from net worth')
  })

  it('spells out the whole mortgage write on the kind argument', () => {
    const described = kindArg().description ?? ''

    expect(described).toContain('"kind": "liability"')
    expect(described).toContain('"amount": 60000')
    expect(described).toContain('`valuation: price-feed` on kind liability is refused')
  })

  it('says in the tool description that no amount may be negative', () => {
    expect(descriptionOf('upsert_holding')).toContain('No amount on a holding may be negative')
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

describe('the read surface says which figure is which', () => {
  it('names the three figures on portfolio_summary and what sharePct divides by', () => {
    const described = descriptionOf('portfolio_summary')

    expect(described).toContain('`grossAssets` is everything owned')
    expect(described).toContain('`totalLiabilities` is everything owed as a positive number')
    expect(described).toContain('`netWorth` is the first minus the second')
    expect(described).toContain('share of ')
    expect(described).toContain('gross assets')
    expect(described).toContain('`sharePct` null')
  })

  it('warns list_holdings readers not to take a liability for something owned', () => {
    const described = descriptionOf('list_holdings')

    expect(described).toContain('A liability is a debt')
    expect(described).toContain('native value is 60000 EUR')
    expect(described).toContain('recorded as a positive balance')
  })

  it('says the stored series is net worth, not gross assets', () => {
    expect(descriptionOf('net_worth_history')).toContain('gross assets less liabilities')
  })
})
