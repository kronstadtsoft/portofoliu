import { unknownSymbolMessage } from '@portfolio/shared/quotes'
import { describe, expect, it } from 'vitest'
import { type Answer, page, written } from './fakes/cms'
import { called, jsonOf, textOf, toolsAnswering } from './fakes/server'

const BOGUS = 'NOTAREALTICKER123'

const symbolRefusal = (symbol: string) =>
  unknownSymbolMessage(symbol, {
    symbol,
    quote: null,
    source: null,
    attempts: [
      {
        source: 'yahoo',
        ok: false,
        message: 'no-price: No data found, symbol may be delisted',
        kind: 'no-price',
        status: null,
      },
    ],
  })

const ARCHIVED_ACCOUNT =
  'That account is archived, and archiving an account closes the positions it holds.'

const refusedField = (path: string, message: string) => ({
  status: 400,
  body: {
    errors: [
      {
        name: 'ValidationError',
        message: `The following field is invalid: ${path}`,
        data: {
          collection: 'holdings',
          errors: [{ message, path }],
        },
      },
    ],
  },
})

const refusedSymbol = (symbol: string) => refusedField('symbol', symbolRefusal(symbol))

const emptyAnswer: Answer = () => page([])

describe('write tools', () => {
  it('rejects unknown fields, invalid amounts, record IDs and dates before writing', async () => {
    const { cms, tools } = toolsAnswering(emptyAnswer)
    for (const args of [
      { id: 1, unexpected: 'extra' },
      { id: 0 },
      { id: 1, closedAt: '2026-02-31' },
      { id: 1, manualValue: { amount: -1, currency: 'RON' } },
      { id: 1, costBasis: { amount: 1, currency: 'RON', unknown: true } },
    ]) {
      await expect(called(tools, 'upsert_holding', args)).rejects.toThrow()
    }
    await expect(called(tools, 'manage_alert', { threshold: 0 })).rejects.toThrow()
    expect(cms.calls).toHaveLength(0)
  })

  it('rejects oversized string fields and excessive scenario arrays before writing', async () => {
    const { cms, tools } = toolsAnswering(emptyAnswer)
    for (const [tool, args] of [
      ['upsert_holding', { name: 'A'.repeat(201) }],
      ['upsert_holding', { symbol: 'S'.repeat(33) }],
      ['upsert_holding', { notes: 'N'.repeat(4001) }],
      ['upsert_account', { name: 'A'.repeat(201) }],
      ['upsert_account', { institution: 'I'.repeat(201) }],
      ['upsert_account', { notes: 'N'.repeat(4001) }],
      ['record_research_note', { company: 'C'.repeat(201) }],
      ['record_research_note', { ticker: 'T'.repeat(33) }],
      ['record_research_note', { quoteSymbol: 'Q'.repeat(33) }],
      ['record_research_note', { description: 'D'.repeat(2001) }],
      ['record_research_note', { revisionReason: 'R'.repeat(501) }],
      [
        'record_research_note',
        { intrinsicValue: { valuePerShare: 10, currency: 'EUR', notes: 'N'.repeat(4001) } },
      ],
      ['record_research_note', { buyZone: { currency: 'EUR', rationaleNote: 'R'.repeat(4001) } }],
      [
        'record_research_note',
        {
          scenarios: Array.from({ length: 7 }, (_, index) => ({ name: `S${index}` })),
        },
      ],
      [
        'record_research_note',
        {
          scenarios: [{ name: 'A'.repeat(101) }],
        },
      ],
      [
        'record_research_note',
        {
          scenarios: [{ name: 'Base', note: 'N'.repeat(4001) }],
        },
      ],
      ['manage_alert', { cooldownHours: 8761 }],
    ] as const) {
      await expect(
        called(tools, tool, args),
        `${tool} ${JSON.stringify(Object.keys(args))}`,
      ).rejects.toThrow()
    }
    expect(cms.calls).toHaveLength(0)
  })

  it('never forwards an unrecognized write response or an internal failure', async () => {
    for (const status of [200, 500]) {
      const { tools } = toolsAnswering(() => ({
        status,
        body: { errors: [{ message: 'private detail' }] },
      }))
      const answer = await called(tools, 'upsert_account', { id: 1, archived: false })
      expect(textOf(answer)).not.toContain('private detail')
    }
  })

  it('creates with a POST and maps accountId onto the relationship', async () => {
    const { cms, tools } = toolsAnswering(() => written({ id: 11, name: 'Gold', kind: 'gold' }))

    await called(tools, 'upsert_holding', { name: 'Gold', kind: 'gold', accountId: 3 })

    expect(cms.calls[0]?.method).toBe('POST')
    expect(cms.calls[0]?.path).toBe('/api/holdings')
    expect(cms.calls[0]?.body).toEqual({ name: 'Gold', kind: 'gold', account: 3 })
  })

  it('writes sectors and countries as shares, and clears them with null', async () => {
    const { cms, tools } = toolsAnswering(emptyAnswer)
    await called(tools, 'upsert_holding', {
      id: 12,
      sectors: [
        { key: 'technology', pct: 20.1 },
        { key: 'energy', pct: 4 },
        { key: 'technology', pct: 5.2 },
      ],
      countries: null,
    })

    expect(cms.calls.at(-1)?.body).toEqual({
      sectors: { technology: 25.3, energy: 4 },
      countries: null,
    })
    await expect(
      called(tools, 'upsert_holding', { id: 12, countries: [{ key: 'USA', pct: 5 }] }),
    ).rejects.toThrow()
  })

  it('hands an agent the reason a symbol was refused, not Payload’s generic sentence', async () => {
    const { tools } = toolsAnswering(() => refusedSymbol(BOGUS))
    const answer = await called(tools, 'upsert_holding', {
      name: 'ZZ Bogus Symbol Probe',
      kind: 'stock',
      valuation: 'price-feed',
      symbol: BOGUS,
      quantity: 5,
    })
    const text = textOf(answer)

    expect(answer.isError).toBe(true)
    expect(text).toContain(BOGUS)
    expect(text).toContain('No price source recognises')
    expect(text).toContain('Check the spelling and the market suffix')
  })

  it('names the field alongside the reason, as the parameter the caller passed', async () => {
    const { tools } = toolsAnswering(() => refusedSymbol(BOGUS))
    const text = textOf(await called(tools, 'upsert_holding', { symbol: BOGUS }))

    expect(text).toContain('symbol: ')
    expect(text).toContain('No price source recognises')
    expect(text).not.toContain('The following field is invalid')
  })

  it('updates with a PATCH on the id and sends only the fields it was given', async () => {
    const { cms, tools } = toolsAnswering(() => written({ id: 11, name: 'Gold' }))

    await called(tools, 'upsert_holding', { id: 11, quantity: 4 })

    expect(cms.calls[0]?.method).toBe('PATCH')
    expect(cms.calls[0]?.path).toBe('/api/holdings/11')
    expect(cms.calls[0]?.body).toEqual({ quantity: 4 })
  })

  it('switches a manual holding onto a feed in one PATCH, clearing nothing by hand', async () => {
    const { cms, tools } = toolsAnswering(() =>
      written({ id: 12, valuation: 'price-feed', symbol: 'VOD.L' }),
    )

    await called(tools, 'upsert_holding', { id: 12, valuation: 'price-feed', symbol: 'VOD.L' })
    const writes = cms.calls.filter((call) => call.method !== 'GET')

    expect(writes).toHaveLength(1)
    expect(cms.calls[0]?.method).toBe('PATCH')
    expect(cms.calls[0]?.path).toBe('/api/holdings/12')
    expect(cms.calls[0]?.body).toEqual({ valuation: 'price-feed', symbol: 'VOD.L' })
  })

  it('switches a price-feed holding onto a hand-kept figure in one PATCH', async () => {
    const { cms, tools } = toolsAnswering(() => written({ id: 12, valuation: 'manual' }))

    await called(tools, 'upsert_holding', {
      id: 12,
      valuation: 'manual',
      manualValue: { amount: 140_000, currency: 'EUR' },
    })

    expect(cms.calls).toHaveLength(1)
    expect(cms.calls[0]?.body).toEqual({
      valuation: 'manual',
      manualValue: { amount: 140_000, currency: 'EUR' },
    })
  })

  it('passes an explicit null through, so the obsolete field can be cleared in the same call', async () => {
    const { cms, tools } = toolsAnswering(() => written({ id: 12, valuation: 'price-feed' }))

    await called(tools, 'upsert_holding', {
      id: 12,
      valuation: 'price-feed',
      symbol: 'VOD.L',
      manualValue: null,
    })

    expect(cms.calls[0]?.body).toEqual({
      valuation: 'price-feed',
      symbol: 'VOD.L',
      manualValue: null,
    })
  })

  it('sends nothing further after a symbol the CMS refuses, so nothing is half-written', async () => {
    const { cms, tools } = toolsAnswering(() => refusedSymbol(BOGUS))
    const answer = await called(tools, 'upsert_holding', {
      id: 12,
      valuation: 'price-feed',
      symbol: BOGUS,
    })

    expect(answer.isError).toBe(true)
    expect(cms.calls).toHaveLength(1)
    expect(cms.calls[0]?.method).toBe('PATCH')
  })

  it('names an alert subject as the CMS expects it', async () => {
    const { cms, tools } = toolsAnswering(() => written({ id: 2, rule: 'crosses-below' }))

    await called(tools, 'manage_alert', {
      researchId: 3,
      rule: 'crosses-below',
      threshold: 30,
      currency: 'RON',
    })

    expect(cms.calls[0]?.body).toEqual({
      research: 3,
      rule: 'crosses-below',
      threshold: 30,
      currency: 'RON',
    })
  })

  it('reports what it wrote back in the same compact shape the read tools use', async () => {
    const { tools } = toolsAnswering(() =>
      written({ id: 8, name: 'Bank', type: 'bank', currency: 'EUR', archived: false }),
    )
    const answer = jsonOf(
      await called(tools, 'upsert_account', { name: 'Bank', type: 'bank', currency: 'EUR' }),
    ) as Record<string, unknown>

    expect(answer).toMatchObject({
      saved: true,
      operation: 'created',
      collection: 'accounts',
      doc: { id: 8, name: 'Bank', type: 'bank', currency: 'EUR', archived: false },
    })
  })

  it('reports how many open holdings the archive closed, and that they stay closed', async () => {
    const { tools } = toolsAnswering(() =>
      written({ id: 8, name: 'Bank', archived: true, closedHoldings: 3 }),
    )
    const answer = jsonOf(
      await called(tools, 'upsert_account', { id: 8, archived: true }),
    ) as Record<string, unknown>

    expect(answer['closedHoldings']).toBe(3)
    expect(String(answer['note'])).toContain('3 open holdings')
    expect(String(answer['note'])).toContain('does not reopen them')
    expect(answer['doc']).not.toHaveProperty('closedHoldings')
  })

  it('says the archive closed nothing rather than staying silent about it', async () => {
    const { tools } = toolsAnswering(() =>
      written({ id: 8, name: 'Bank', archived: true, closedHoldings: 0 }),
    )
    const answer = jsonOf(
      await called(tools, 'upsert_account', { id: 8, archived: true }),
    ) as Record<string, unknown>

    expect(answer['closedHoldings']).toBe(0)
    expect(answer).not.toHaveProperty('note')
  })

  it('says nothing about closed holdings on a write that archived nothing', async () => {
    const { tools } = toolsAnswering(() => written({ id: 8, name: 'Bank', archived: false }))
    const answer = jsonOf(await called(tools, 'upsert_account', { id: 8, name: 'Bank' })) as Record<
      string,
      unknown
    >

    expect(answer).not.toHaveProperty('closedHoldings')
    expect(answer).not.toHaveProperty('note')
  })

  it('hands an agent the reason a holding may not sit open in an archived account', async () => {
    const { tools } = toolsAnswering(() => refusedField('account', ARCHIVED_ACCOUNT))
    const answer = await called(tools, 'upsert_holding', { name: 'Gold', accountId: 4 })
    const text = textOf(answer)

    expect(answer.isError).toBe(true)
    expect(text).toContain('accountId: ')
    expect(text).toContain(ARCHIVED_ACCOUNT)
    expect(text).not.toContain('The following field is invalid')
  })
})
