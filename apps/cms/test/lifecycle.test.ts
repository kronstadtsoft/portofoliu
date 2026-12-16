import { describe, expect, it } from 'vitest'
import { attempt, priceFed, request, resolves, traversed, unknownTo } from './fakes/holdings'

const ISO = /^\d{4}-\d{2}-\d{2}T/

const STAMPED_ON = '2026-03-01T00:00:00.000Z'

const FORGED = '1999-01-01T00:00:00.000Z'

describe('holdings.lifecycle', () => {
  it('defaults a new holding to active', async () => {
    const { row, refused } = await attempt({
      data: {
        name: 'Vodafone Group',
        kind: 'stock',
        valuation: 'price-feed',
        symbol: 'VOD.L',
        quantity: 250,
      },
      resolve: resolves,
    })

    expect(refused).toBeNull()
    expect(row['lifecycle']).toBe('active')
  })

  it('leaves an untouched lifecycle unstamped', async () => {
    const { row, refused } = await attempt({ data: { quantity: 300 }, doc: priceFed() })

    expect(refused).toBeNull()
    expect(row['lifecycleChangedAt']).toBeNull()
  })

  it('stamps lifecycleChangedAt when the lifecycle moves', async () => {
    const { row, refused } = await attempt({
      data: { lifecycle: 'delisted' },
      doc: priceFed({ lifecycle: 'active' }),
    })

    expect(refused).toBeNull()
    expect(row['lifecycle']).toBe('delisted')
    expect(String(row['lifecycleChangedAt'])).toMatch(ISO)
  })

  it('stamps a holding created straight into a non-default state', async () => {
    const { row, refused } = await attempt({
      data: {
        name: 'A dead listing',
        kind: 'stock',
        valuation: 'price-feed',
        symbol: 'XLM.L',
        quantity: 29_743,
        lifecycle: 'delisted',
      },
    })

    expect(refused).toBeNull()
    expect(String(row['lifecycleChangedAt'])).toMatch(ISO)
  })

  it('stamps again when a delisted holding is brought back to active', async () => {
    const { row, refused } = await attempt({
      data: { lifecycle: 'active' },
      doc: priceFed({ lifecycle: 'delisted' }),
      resolve: resolves,
    })

    expect(refused).toBeNull()
    expect(row['lifecycle']).toBe('active')
    expect(String(row['lifecycleChangedAt'])).toMatch(ISO)
  })
})

describe('marking a price-feed holding delisted', () => {
  it('is accepted with the symbol left in place', async () => {
    const { row, refused } = await attempt({
      data: { lifecycle: 'delisted' },
      doc: priceFed({ symbol: 'XLM.L' }),
    })

    expect(refused).toBeNull()
    expect(row['valuation']).toBe('price-feed')
    expect(row['symbol']).toBe('XLM.L')
  })

  it('does not ask the price sources about a symbol that no longer trades', async () => {
    const { row, refused } = await attempt({
      data: { lifecycle: 'delisted', symbol: 'XLM.L' },
      doc: priceFed({ symbol: 'VOD.L' }),
      resolve: unknownTo,
    })

    expect(refused).toBeNull()
    expect(row['symbol']).toBe('XLM.L')
  })

  it('checks the symbol again once the holding is active', async () => {
    const { refused } = await attempt({
      data: { symbol: 'NOPE.L' },
      doc: priceFed({ lifecycle: 'active' }),
      resolve: unknownTo,
    })

    expect(refused).toContain('NOPE.L')
  })

  it('checks an unchanged symbol again when a delisted holding is reactivated', async () => {
    const { refused } = await attempt({
      data: { lifecycle: 'active' },
      doc: priceFed({ lifecycle: 'delisted', symbol: 'GONE.L' }),
      resolve: unknownTo,
    })

    expect(refused).toContain('GONE.L')
  })

  it('refuses a malformed symbol on reactivation without asking any source', async () => {
    const { refused } = await attempt({
      data: { lifecycle: 'active' },
      doc: priceFed({ lifecycle: 'delisted', symbol: 'a/b?c=d' }),
    })

    expect(refused).toMatch(/1 to 24 letters/)
  })
})

describe('recording the terminal value of a delisted holding', () => {
  it('takes the switch to manual with a zero amount on the same row', async () => {
    const { row, refused } = await attempt({
      data: { valuation: 'manual', manualValue: { amount: 0, currency: 'EUR' } },
      doc: priceFed({ lifecycle: 'delisted', symbol: 'XLM.L', quantity: 29_743 }),
    })

    expect(refused).toBeNull()
    expect(row['valuation']).toBe('manual')
    expect(row['symbol']).toBeNull()
    expect(row['lifecycle']).toBe('delisted')
    expect(row['quantity']).toBe(29_743)
    expect(row['manualValue']).toMatchObject({ amount: 0, currency: 'EUR' })
    expect(row['lifecycleChangedAt']).toBeNull()
  })
})

describe('lifecycleChangedAt is the server’s to write', () => {
  it('keeps the stored stamp when a caller sends one on an unchanged lifecycle', async () => {
    const { row, refused } = await attempt({
      data: { quantity: 300, lifecycleChangedAt: FORGED },
      doc: priceFed({ lifecycle: 'delisted', lifecycleChangedAt: STAMPED_ON }),
    })

    expect(refused).toBeNull()
    expect(row['lifecycleChangedAt']).toBe(STAMPED_ON)
  })

  it('stamps the clock, not the caller, when a forged date rides a genuine transition', async () => {
    const { row, refused } = await attempt({
      data: { lifecycle: 'delisted', lifecycleChangedAt: FORGED },
      doc: priceFed({ lifecycle: 'active', lifecycleChangedAt: STAMPED_ON }),
    })

    expect(refused).toBeNull()
    expect(row['lifecycle']).toBe('delisted')
    expect(row['lifecycleChangedAt']).not.toBe(FORGED)
    expect(String(row['lifecycleChangedAt'])).toMatch(ISO)
  })

  it('is refused by the field guard before the hook is reached at all', async () => {
    const merged = await traversed(
      { quantity: 300, lifecycleChangedAt: FORGED },
      priceFed({ lifecycle: 'delisted', lifecycleChangedAt: STAMPED_ON }),
      request(),
    )

    expect(merged['lifecycleChangedAt']).toBe(STAMPED_ON)
  })
})
