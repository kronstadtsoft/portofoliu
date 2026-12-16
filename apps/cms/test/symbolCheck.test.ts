import { describe, expect, it } from 'vitest'
import { SYMBOL_SHAPE_MESSAGE } from '../src/hooks/symbolCheck'
import { attempt, harness, never, outcome, quoted, refusal, run } from './fakes/symbolCheck'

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
      { data: { valuation: 'price-feed', symbol: '../../etc' } },
    )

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
})
