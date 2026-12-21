import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SymbolResolver } from '../src/hooks/symbolCheck'
import {
  attempt,
  failing,
  feed,
  harness,
  outcome,
  quoted,
  refusal,
  run,
  stalls,
} from './fakes/symbolCheck'

describe('the symbol check has its own budget', () => {
  it('accepts the write down the unreachable path when a source never answers', async () => {
    const { harness: used, result } = await run(stalls, feed('TLV.RO'))

    expect(result).toEqual({ valuation: 'price-feed', symbol: 'TLV.RO' })
    expect(used.logged).toHaveLength(1)
    expect(String(used.logged[0]?.data['message'])).toContain('gave up after')
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('never refuses a write because the check ran out of time', async () => {
    expect(await refusal(stalls, feed('NOTAREALTICKER123'))).toBe('the write was accepted')
  })

  it('aborts the signal on timeout and clears its timer on fast resolution', async () => {
    vi.useFakeTimers()

    let fastSignal: AbortSignal | undefined
    const fastCheck = run(
      (symbol, signal) => {
        fastSignal = signal
        return Promise.resolve(quoted(symbol))
      },
      feed('AAPL'),
      harness(),
      4000,
    )

    await fastCheck
    expect(fastSignal?.aborted).toBe(false)
    expect(vi.getTimerCount()).toBe(0)

    let timedOutSignal: AbortSignal | undefined
    const slowCheck = run(
      (_symbol, signal) => {
        timedOutSignal = signal
        return stalls()
      },
      feed('TLV.RO'),
      harness(),
      4000,
    )

    await vi.advanceTimersByTimeAsync(4000)
    await slowCheck
    expect(timedOutSignal?.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('a blanket block is not a statement about the symbol', () => {
  const blanket = [401, 403, 408, 423, 429, 451, 503]

  for (const status of blanket) {
    it(`accepts and records when a source answers ${status}`, async () => {
      const { harness: used } = await run(
        failing({ kind: 'http', status, message: `http: yahoo answered ${status}` }),
        feed('AAPL'),
      )

      expect(used.logged).toHaveLength(1)
    })
  }

  for (const status of [400, 404, 410]) {
    it(`refuses when a source answers ${status}`, async () => {
      const message = await refusal(
        failing({ kind: 'http', status, message: `http: yahoo answered ${status}` }),
        feed('NOPE'),
      )

      expect(message).toContain('NOPE')
    })
  }
})

describe('one request checks one symbol once', () => {
  it('reuses the verdict across a bulk write and logs the outage once', async () => {
    const used = harness()
    let calls = 0
    const counted: SymbolResolver = (symbol) => {
      calls += 1

      return Promise.resolve(
        outcome(symbol, { attempts: [attempt({ kind: 'network', message: 'network: reset' })] }),
      )
    }

    await run(counted, feed('TLV.RO'), used)
    await run(counted, feed('TLV.RO'), used)
    await run(counted, feed('TLV.RO'), used)

    expect(calls).toBe(1)
    expect(used.logged).toHaveLength(1)
  })

  it('collapses concurrent documents of one bulk write into a single walk and audit row', async () => {
    const used = harness()
    let calls = 0
    const counted: SymbolResolver = (symbol) => {
      calls += 1

      return new Promise((settle) => {
        setTimeout(() => {
          settle(
            outcome(symbol, {
              attempts: [attempt({ kind: 'network', message: 'network: reset' })],
            }),
          )
        }, 5)
      })
    }

    await Promise.all([
      run(counted, feed('TLV.RO'), used),
      run(counted, feed('TLV.RO'), used),
      run(counted, feed('TLV.RO'), used),
    ])

    expect(calls).toBe(1)
    expect(used.logged).toHaveLength(1)
  })

  it('still checks a second, different symbol in the same request', async () => {
    const used = harness()
    const seen: string[] = []
    const counted: SymbolResolver = (symbol) => {
      seen.push(symbol)

      return Promise.resolve(quoted(symbol))
    }

    await run(counted, feed('AAPL'), used)
    await run(counted, feed('ASML.AS'), used)

    expect(seen).toEqual(['AAPL', 'ASML.AS'])
  })
})
