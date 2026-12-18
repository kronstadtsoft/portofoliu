import { unknownSymbolMessage } from '@portfolio/shared/quotes'
import { describe, expect, it } from 'vitest'
import { serverWithGrant } from '../src/server'
import { type Answer, fakeCms, page, written } from './fakes/cms'
import { called, jsonOf, KEY, textOf, toolsAnswering } from './fakes/server'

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

const schemaOf = (tool: string) => {
  const server = serverWithGrant(fakeCms(emptyAnswer).fetcher, {
    key: KEY,
    keyId: 1,
    scope: 'read-write',
  })

  return server.toolInputSchemaJson(tool) as {
    properties?: Record<string, { description?: string }>
  }
}

const alertSchema = () => schemaOf('manage_alert')

const writeToolDescription = (name: string) =>
  toolsAnswering(emptyAnswer).tools.get(name)?.description ?? ''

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

describe('manage_alert documentation', () => {
  it('opens with the create/update contract the other write tools use', () => {
    expect(writeToolDescription('manage_alert')).toContain('Omit `id` to create')
    expect(writeToolDescription('manage_alert')).toContain('pass it to update')
  })

  it('documents the cooldown and active defaults, and never the word deleted', () => {
    const { properties } = alertSchema()
    const names = [
      'id',
      'researchId',
      'holdingId',
      'rule',
      'threshold',
      'currency',
      'active',
      'cooldownHours',
    ] as const
    const described = Object.fromEntries(
      names.map((name) => [name, properties?.[name]?.description ?? '']),
    )

    expect(described['active']).toContain('Defaults to true')
    expect(described['cooldownHours']).toContain('168')
    expect(described['cooldownHours']).toContain('one week')
    for (const [name, description] of Object.entries(described)) {
      expect(description.length, `${name} has no description`).toBeGreaterThan(0)
    }
    expect(writeToolDescription('manage_alert')).not.toContain('deleted')
  })
})

describe('upsert_holding documentation', () => {
  it('carries one worked example of each direction the valuation switch runs in', () => {
    const { properties } = schemaOf('upsert_holding')
    const valuation: { description?: string } | undefined = properties?.['valuation']
    const said = valuation?.description ?? ''

    expect(said).toContain('{"id": 12, "valuation": "price-feed", "symbol": "VOD.L"}')
    expect(said).toContain(
      '{"id": 12, "valuation": "manual", "manualValue": {"amount": 140000, "currency": "EUR"}}',
    )
  })

  it('says the switch keeps the row rather than replacing it', () => {
    const said = writeToolDescription('upsert_holding')

    expect(said).toContain('Switching `valuation` clears the unused field')
    expect(said).toContain('history survive the switch')
  })

  it('documents null as the clear and omission as leave alone on both switched fields', () => {
    const { properties } = schemaOf('upsert_holding')

    for (const name of ['symbol', 'manualValue'] as const) {
      const description = properties?.[name]?.description ?? ''

      expect(description, `${name} has no description`).toContain('null clears it')
      expect(description).toContain('it is left')
    }

    for (const name of ['valuation'] as const) {
      expect(properties?.[name]?.description ?? '').toContain('mode switch')
    }
  })
})

describe('tool description wording', () => {
  it('says on upsert_account what archiving does to the holdings and to the total', () => {
    const description = writeToolDescription('upsert_account')

    expect(description).toContain('closes every open holding')
    expect(description).toContain('removes both assets and debts from current totals')
    expect(description).toContain('closedHoldings')
    expect(description).toContain('Unarchiving does not reopen anything')
    expect(description).toContain('no holding may be attached to it')
    expect(description).not.toContain('holdings stay counted in net worth')
  })

  it('says on upsert_holding that an archived account takes neither a new nor a reopened position', () => {
    const description = writeToolDescription('upsert_holding')

    expect(description).toContain('An archived account holds no open positions')
    expect(description).toContain('`closedAt` may not be cleared')
  })

  it('points from the research list to the tool that reads the prose', () => {
    expect(writeToolDescription('list_research')).toContain('get_research_note')
  })

  it('says an alert event still reads correctly after deactivation, not deletion', () => {
    expect(writeToolDescription('list_alerts')).toContain('deactivated')
    expect(writeToolDescription('list_alerts')).not.toContain('deleted')
  })
})
