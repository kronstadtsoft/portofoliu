import { describe, expect, it } from 'vitest'
import { Holdings } from '../src/collections/Holdings'
import { Research } from '../src/collections/Research'
import {
  RECENT_PRICE_MAX_AGE_MS,
  recordUnverifiedQuoteSymbol,
  recordUnverifiedSymbol,
  SYMBOL_SHAPE_MESSAGE,
} from '../src/hooks/symbolCheck'
import {
  attempt,
  harness,
  never,
  outcome,
  quoted,
  refusal,
  run,
  runResearch,
  validateOnly,
} from './fakes/symbolCheck'

describe('checkSymbolResolves', () => {
  it('names the symbol when no source recognises it', async () => {
    const message = await refusal((symbol) => Promise.resolve(outcome(symbol)), {
      data: { valuation: 'price-feed', symbol: 'NOTAREALTICKER123' },
    })

    expect(message).toContain('NOTAREALTICKER123')
    expect(message).toContain('No price source recognises')
  })

  it('refuses a symbol no source in the chain even claims', async () => {
    const message = await refusal(
      (symbol) =>
        Promise.resolve(
          outcome(symbol, {
            attempts: [
              attempt({ source: 'manual', kind: 'unsupported', message: 'no source claims it' }),
            ],
          }),
        ),
      { data: { valuation: 'price-feed', symbol: 'NOBODYS' } },
    )

    expect(message).toContain('NOBODYS')
    expect(message).toContain('No price source recognises')
  })

  it('refuses a malformed symbol before any source is asked', async () => {
    const message = await refusal(never, {
      data: { valuation: 'price-feed', symbol: '../../etc' },
    })

    expect(message).toBe(SYMBOL_SHAPE_MESSAGE)
  })

  it('accepts a symbol every source recognises', async () => {
    const { result } = await run((symbol) => Promise.resolve(quoted(symbol)), {
      data: { valuation: 'price-feed', symbol: 'AAPL' },
    })

    expect(result).toEqual({ valuation: 'price-feed', symbol: 'AAPL' })
  })

  it('does not reach a source when an edit leaves the symbol alone', async () => {
    const { result } = await run(never, {
      operation: 'update',
      data: { quantity: 12 },
      originalDoc: { valuation: 'price-feed', symbol: 'AAPL' },
    })

    expect(result).toEqual({ quantity: 12 })
  })

  it('does not reach a source for a manually valued holding', async () => {
    const { result } = await run(never, {
      data: { valuation: 'manual', manualValue: { amount: 10, currency: 'EUR' } },
    })

    expect(result).toEqual({ valuation: 'manual', manualValue: { amount: 10, currency: 'EUR' } })
  })

  it('checks the symbol again when an edit changes it', async () => {
    const message = await refusal((symbol) => Promise.resolve(outcome(symbol)), {
      operation: 'update',
      data: { symbol: 'APPL' },
      originalDoc: { valuation: 'price-feed', symbol: 'AAPL' },
    })

    expect(message).toContain('APPL')
  })

  it('accepts the write and records the symbol when no source can be reached', async () => {
    const { harness: used, result } = await run(
      (symbol) =>
        Promise.resolve(
          outcome(symbol, {
            attempts: [attempt({ kind: 'network', message: 'network: connection reset' })],
          }),
        ),
      { data: { valuation: 'price-feed', symbol: 'TLV.RO' } },
    )

    expect(result).toEqual({ valuation: 'price-feed', symbol: 'TLV.RO' })
    expect(used.logged).toHaveLength(1)
    expect(used.logged[0]?.collection).toBe('price-fetch-log')
    expect(used.logged[0]?.data['symbol']).toBe('TLV.RO')
    expect(String(used.logged[0]?.data['message'])).toContain(
      'saved without the symbol being checked',
    )
  })

  it('treats a rate-limited source as an outage rather than a verdict', async () => {
    const { harness: used } = await run(
      (symbol) =>
        Promise.resolve(
          outcome(symbol, {
            attempts: [attempt({ kind: 'http', status: 429, message: 'http: yahoo answered 429' })],
          }),
        ),
      { data: { valuation: 'price-feed', symbol: 'AAPL' } },
    )

    expect(used.logged).toHaveLength(1)
  })

  it('treats a 404 as the source saying there is no such symbol', async () => {
    const message = await refusal(
      (symbol) =>
        Promise.resolve(
          outcome(symbol, {
            attempts: [attempt({ kind: 'http', status: 404, message: 'http: yahoo answered 404' })],
          }),
        ),
      { data: { valuation: 'price-feed', symbol: 'NOPE' } },
    )

    expect(message).toContain('NOPE')
  })

  it('still accepts the write when the unverified note cannot be written', async () => {
    const { harness: used, result } = await run(
      (symbol) =>
        Promise.resolve(
          outcome(symbol, {
            attempts: [attempt({ kind: 'network', message: 'network: connection reset' })],
          }),
        ),
      { data: { valuation: 'price-feed', symbol: 'TLV.RO' } },
      harness({ failCreate: true }),
    )

    expect(result).toEqual({ valuation: 'price-feed', symbol: 'TLV.RO' })
    expect(used.warnings).toHaveLength(1)
  })

  it('trims leading and trailing whitespace on holdings.symbol and turns blank into null', async () => {
    const trimmed = await run((symbol) => Promise.resolve(quoted(symbol)), {
      data: { valuation: 'price-feed', symbol: ' AAPL ' },
    })
    expect(trimmed.result).toEqual({ valuation: 'price-feed', symbol: 'AAPL' })

    const unchanged = await run(never, {
      operation: 'update',
      data: { symbol: ' AAPL ' },
      originalDoc: { valuation: 'price-feed', symbol: 'AAPL' },
    })
    expect(unchanged.result).toEqual({ symbol: 'AAPL' })

    const blank = await run(never, {
      data: { valuation: 'price-feed', symbol: '   ' },
    })
    expect(blank.result).toEqual({ valuation: 'price-feed', symbol: null })
  })

  it('short-circuits with zero upstream calls when D1 holds a recent positive price', async () => {
    const recentAt = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
    const used = harness({
      prices: [{ symbol: 'AAPL', price: 185.5, checkedAt: recentAt }],
    })

    const { result } = await run(never, { data: { valuation: 'price-feed', symbol: 'AAPL' } }, used)

    expect(result).toEqual({ valuation: 'price-feed', symbol: 'AAPL' })
    expect(used.findCalls).toHaveLength(1)
    expect(used.findCalls[0]?.['sort']).toBe('-fetchedAt')
    expect(used.logged).toHaveLength(0)
  })

  it('falls through to live upstream check when stored price is stale or non-positive', async () => {
    const staleAt = new Date(Date.now() - RECENT_PRICE_MAX_AGE_MS - 60_000).toISOString()
    const recentAt = new Date(Date.now() - 60_000).toISOString()

    const staleHarness = harness({
      prices: [{ symbol: 'OLD.L', price: 50, checkedAt: staleAt }],
    })
    const staleMsg = await refusal(
      (symbol) => Promise.resolve(outcome(symbol)),
      { data: { valuation: 'price-feed', symbol: 'OLD.L' } },
      staleHarness,
    )
    expect(staleMsg).toContain('OLD.L')

    const zeroHarness = harness({
      prices: [{ symbol: 'BAD.L', price: 0, checkedAt: recentAt }],
    })
    const zeroMsg = await refusal(
      (symbol) => Promise.resolve(outcome(symbol)),
      { data: { valuation: 'price-feed', symbol: 'BAD.L' } },
      zeroHarness,
    )
    expect(zeroMsg).toContain('BAD.L')
  })

  it('degrades gracefully to live upstream check when D1 lookup throws', async () => {
    const used = harness({ failFind: true })
    const { result } = await run(
      (symbol) => Promise.resolve(quoted(symbol)),
      { data: { valuation: 'price-feed', symbol: 'AAPL' } },
      used,
    )

    expect(result).toEqual({ valuation: 'price-feed', symbol: 'AAPL' })
    expect(used.warnings).toHaveLength(1)
  })

  it('does not log an unverified symbol when later validation aborts the save before afterChange', async () => {
    const used = harness()

    await validateOnly(
      (symbol) =>
        Promise.resolve(
          outcome(symbol, {
            attempts: [attempt({ kind: 'network', message: 'network: connection reset' })],
          }),
        ),
      { data: { valuation: 'price-feed', symbol: 'TLV.RO' } },
      used,
    )

    expect(used.logged).toHaveLength(0)
  })

  it('uses the right collection noun for holdings vs research notes and wires afterChange hooks', async () => {
    expect(Holdings.hooks?.afterChange).toContain(recordUnverifiedSymbol)
    expect(Research.hooks?.afterChange).toContain(recordUnverifiedQuoteSymbol)

    const unreachable = (symbol: string) =>
      Promise.resolve(
        outcome(symbol, {
          attempts: [attempt({ kind: 'network', message: 'network: connection reset' })],
        }),
      )

    const holdingRun = await run(unreachable, {
      data: { valuation: 'price-feed', symbol: 'TLV.RO' },
    })
    expect(String(holdingRun.harness.logged[0]?.data['message'])).toContain(
      'the holding carrying TLV.RO was saved without the symbol being checked',
    )

    const researchRun = await runResearch(unreachable, {
      data: { quoteSymbol: 'ASML.AS' },
    })
    expect(researchRun.harness.logged).toHaveLength(1)
    expect(String(researchRun.harness.logged[0]?.data['message'])).toContain(
      'the research note carrying ASML.AS was saved without the symbol being checked',
    )
  })
})
