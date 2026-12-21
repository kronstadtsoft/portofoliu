import { describe, expect, it } from 'vitest'
import {
  attempt,
  owed,
  priceFed,
  type Row,
  request,
  resolves,
  stored,
  traversed,
  unknownTo,
} from './fakes/holdings'

const CLEARED = { amount: null, currency: null, asOf: null }

const manualValueOf = (row: Row): Record<string, unknown> =>
  row['manualValue'] as Record<string, unknown>

describe('switching a holding between manual and price-feed', () => {
  it('moves a hand-valued holding onto a feed in one write, clearing the manual value', async () => {
    const { row, refused } = await attempt({
      data: { valuation: 'price-feed', symbol: 'VOD.L' },
      doc: stored(),
      resolve: resolves,
    })

    expect(refused).toBeNull()
    expect(row).toMatchObject({ valuation: 'price-feed', symbol: 'VOD.L' })
    expect(manualValueOf(row)).toEqual(CLEARED)
  })

  it('moves a priced holding back to a hand-kept figure in one write, clearing the symbol', async () => {
    const { row, refused } = await attempt({
      data: { valuation: 'manual', manualValue: { amount: 9000, currency: 'EUR' } },
      doc: priceFed(),
    })

    expect(refused).toBeNull()
    expect(row).toMatchObject({ valuation: 'manual', symbol: null })
    expect(manualValueOf(row)).toMatchObject({ amount: 9000, currency: 'EUR' })
  })

  it('accepts the obsolete field being cleared explicitly in the same write', async () => {
    const onto = await attempt({
      data: { valuation: 'price-feed', symbol: 'VOD.L', manualValue: null },
      doc: stored(),
      resolve: resolves,
    })
    const back = await attempt({
      data: { valuation: 'manual', symbol: null, manualValue: { amount: 5, currency: 'RON' } },
      doc: priceFed(),
    })

    expect(onto.refused).toBeNull()
    expect(manualValueOf(onto.row)).toEqual(CLEARED)
    expect(back.refused).toBeNull()
    expect(back.row['symbol']).toBeNull()
  })

  it('keeps the account, the figures and the notes either way round', async () => {
    const onto = await attempt({
      data: { valuation: 'price-feed', symbol: 'VOD.L' },
      doc: stored(),
      resolve: resolves,
    })
    const back = await attempt({
      data: { valuation: 'manual', manualValue: { amount: 140_000, currency: 'EUR' } },
      doc: priceFed({ unitMultiplier: 0.5 }),
    })

    for (const { row } of [onto, back]) {
      expect(row['account']).toBe(3)
      expect(row['notes']).toBe('Bought in 2019.')
      expect(row['costBasis']).toMatchObject({ amount: 120_000, currency: 'EUR' })
    }

    expect(onto.row).toMatchObject({ quantity: 1, unitMultiplier: 1 })
    expect(back.row).toMatchObject({ quantity: 250, unitMultiplier: 0.5 })
  })

  it('leaves a holding that only changes its quantity in the mode it was in', async () => {
    const feed = await attempt({ data: { quantity: 300 }, doc: priceFed() })
    const hand = await attempt({ data: { quantity: 2 }, doc: stored() })

    expect(feed.row).toMatchObject({ valuation: 'price-feed', symbol: 'VOD.L', quantity: 300 })
    expect(hand.row['valuation']).toBe('manual')
    expect(manualValueOf(hand.row)).toMatchObject({ amount: 140_000, currency: 'EUR' })
  })

  it('trims surrounding whitespace on holdings.symbol when saving a price-feed holding', async () => {
    const { row, refused } = await attempt({
      data: {
        name: 'Apple Inc.',
        kind: 'stock',
        valuation: 'price-feed',
        symbol: '  AAPL  ',
        quantity: 10,
      },
      resolve: resolves,
    })

    expect(refused).toBeNull()
    expect(row['symbol']).toBe('AAPL')

    const whitespaceOnly = await attempt({
      data: {
        name: 'Blank symbol',
        kind: 'stock',
        valuation: 'price-feed',
        symbol: '   ',
        quantity: 10,
      },
      resolve: resolves,
    })

    expect(whitespaceOnly.written).toBe(0)
    expect(whitespaceOnly.refused).toContain('A price-feed holding needs a symbol')
  })
})

describe('a contradictory holding is refused, and nothing is written', () => {
  it('refuses a manual amount sent alongside valuation price-feed', async () => {
    const { refused, written } = await attempt({
      data: {
        valuation: 'price-feed',
        symbol: 'VOD.L',
        manualValue: { amount: 1, currency: 'EUR' },
      },
      doc: stored(),
      resolve: resolves,
    })

    expect(written).toBe(0)
    expect(refused).toContain('A price-feed holding must not carry a manual value')
  })

  it('refuses a symbol sent alongside valuation manual', async () => {
    const { refused, written } = await attempt({
      data: { valuation: 'manual', symbol: 'AAPL', manualValue: { amount: 1, currency: 'EUR' } },
      doc: priceFed(),
    })

    expect(written).toBe(0)
    expect(refused).toContain('A manually valued holding must not carry a symbol')
  })

  it('refuses a switch to price-feed that names no symbol', async () => {
    const { refused, written } = await attempt({ data: { valuation: 'price-feed' }, doc: stored() })

    expect(written).toBe(0)
    expect(refused).toContain('A price-feed holding needs a symbol')
  })

  it('refuses a switch to manual that carries no amount', async () => {
    const { refused } = await attempt({ data: { valuation: 'manual' }, doc: priceFed() })

    expect(refused).toContain('A manually valued holding needs an amount')
  })

  it('refuses clearing the manual value of a holding that stays manual', async () => {
    const { refused } = await attempt({ data: { manualValue: null }, doc: stored() })

    expect(refused).toContain('A manually valued holding needs an amount')
  })

  it('leaves the row untouched when the new symbol is one no source recognises', async () => {
    const { refused, written } = await attempt({
      data: { valuation: 'price-feed', symbol: 'APPL' },
      doc: stored(),
      resolve: unknownTo,
    })

    expect(written).toBe(0)
    expect(refused).toContain('APPL')
    expect(refused).toContain('No price source recognises')
  })
})

describe('what is owed is a liability, and it is written positive', () => {
  it('accepts a liability carrying the positive balance outstanding', async () => {
    const { row, refused } = await attempt({
      data: {
        name: 'Mortgage on the flat',
        kind: 'liability',
        valuation: 'manual',
        manualValue: { amount: 60_000, currency: 'EUR' },
      },
    })

    expect(refused).toBeNull()
    expect(row).toMatchObject({ kind: 'liability', valuation: 'manual' })
    expect(manualValueOf(row)).toMatchObject({ amount: 60_000, currency: 'EUR' })
  })

  it('accepts a payment down against the balance, which is still positive', async () => {
    const { refused, row } = await attempt({
      data: { manualValue: { amount: 57_500, currency: 'EUR' } },
      doc: owed(),
    })

    expect(refused).toBeNull()
    expect(manualValueOf(row)).toMatchObject({ amount: 57_500 })
  })

  it('refuses a negative manual value and says where the debt belongs instead', async () => {
    const { refused, written } = await attempt({
      data: { valuation: 'manual', manualValue: { amount: -60_000, currency: 'EUR' } },
      doc: stored(),
    })

    expect(written).toBe(0)
    expect(refused).toContain('cannot be worth a negative amount')
    expect(refused).toContain('kind liability')
    expect(refused).toContain('never an asset of -60000')
  })

  it('refuses a negative cost basis for the same reason', async () => {
    const { refused, written } = await attempt({
      data: { costBasis: { amount: -1200, currency: 'EUR' } },
      doc: stored(),
    })

    expect(written).toBe(0)
    expect(refused).toContain('A cost basis cannot be negative')
    expect(refused).toContain('kind liability')
  })

  it('refuses to price a liability from a feed, because nothing prices a mortgage', async () => {
    const { refused, written } = await attempt({
      data: { valuation: 'price-feed', symbol: 'VOD.L' },
      doc: owed(),
    })

    expect(written).toBe(0)
    expect(refused).toContain('Nothing prices a debt')
    expect(refused).toContain('valuation to manual')
  })

  it('refuses a liability created straight onto a feed, before any source is reached', async () => {
    const { refused, written } = await attempt({
      data: { name: 'Mortgage', kind: 'liability', valuation: 'price-feed', symbol: 'VOD.L' },
    })

    expect(written).toBe(0)
    expect(refused).toContain('Nothing prices a debt')
  })
})

describe('two writes racing on the same holding', () => {
  it('each land a coherent row, so no race leaves a mixed state', async () => {
    const doc = stored()
    const [onto, back] = await Promise.all([
      attempt({ data: { valuation: 'price-feed', symbol: 'VOD.L' }, doc, resolve: resolves }),
      attempt({
        data: { valuation: 'manual', manualValue: { amount: 141_000, currency: 'EUR' } },
        doc,
      }),
    ])

    expect(onto.row).toMatchObject({ valuation: 'price-feed', symbol: 'VOD.L' })
    expect(manualValueOf(onto.row)).toEqual(CLEARED)
    expect(back.row).toMatchObject({ valuation: 'manual', symbol: null })
    expect(manualValueOf(back.row)).toMatchObject({ amount: 141_000 })
    expect(doc['valuation'], 'a save must not edit the row it read').toBe('manual')
  })
})

describe('Payload’s own field traversal', () => {
  it('fills the fields a PATCH left out from the stored row, which is why the switch has to clear', async () => {
    const merged = await traversed(
      { valuation: 'price-feed', symbol: 'VOD.L' },
      stored(),
      request(),
    )

    expect(manualValueOf(merged)['amount'], 'the stale amount is merged back in').toBe(140_000)
  })

  it('turns an explicit null money group into a cleared one, which it can traverse', async () => {
    const merged = await traversed(
      { valuation: 'price-feed', symbol: 'VOD.L', manualValue: null },
      stored(),
      request(),
    )

    expect(manualValueOf(merged)).toEqual(CLEARED)
  })
})
