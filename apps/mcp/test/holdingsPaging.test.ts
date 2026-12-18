import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { bulkLedger } from './fakes/bulkLedger'
import { called, jsonOf, textOf, toolsAnswering } from './fakes/server'

const NOW = '2026-08-07T09:00:00.000Z'

const BYTES_PER_TOKEN = 3.4

const DEFAULT_PAGE_TOKENS = 6000

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterAll(() => {
  vi.useRealTimers()
})

interface Listing {
  readonly baseCurrency: string
  readonly rows: Record<string, unknown>[]
  readonly total: number
  readonly truncated: boolean
  readonly nextCursor?: string
}

const list = async (count: number, args: Record<string, unknown> = {}) => {
  const wired = toolsAnswering(bulkLedger(count))
  const result = await called(wired.tools, 'list_holdings', args)

  return { ...wired, result, listing: (result.isError ? {} : jsonOf(result)) as Listing }
}

describe('list_holdings on a full ledger', () => {
  it('keeps the default page well inside an assistant context', async () => {
    const { result, listing } = await list(300)

    expect(textOf(result).length / BYTES_PER_TOKEN).toBeLessThan(DEFAULT_PAGE_TOKENS)
    expect(listing.rows).toHaveLength(25)
    expect(listing.total).toBe(300)
  })

  it('pages through the ledger with the cursor it hands back, missing and repeating nothing', async () => {
    const seen: unknown[] = []
    let cursor: string | undefined
    const wired = toolsAnswering(bulkLedger(118))

    do {
      const listing = jsonOf(
        await called(wired.tools, 'list_holdings', { limit: 50, ...(cursor ? { cursor } : {}) }),
      ) as Listing
      seen.push(...listing.rows.map((row) => row['id']))
      cursor = listing.nextCursor
    } while (cursor !== undefined)

    expect(seen).toHaveLength(118)
    expect(new Set(seen).size).toBe(118)
  })

  it('says nothing about a next page on the last one', async () => {
    const { listing } = await list(20)

    expect(listing.truncated).toBe(false)
    expect('nextCursor' in listing).toBe(false)
  })

  it('finds one position by part of its name or symbol', async () => {
    const { listing, cms } = await list(300, { query: 'sym42' })
    const holdingsCall = cms.calls.find((call) => call.path === '/api/holdings')

    expect(listing.rows.map((row) => row['id'])).toEqual([42])
    expect(holdingsCall?.search.get('where[or][1][symbol][like]')).toBe('sym42')
  })

  it('narrows by kind', async () => {
    const { listing } = await list(70, { kind: 'cash', limit: 100 })

    expect(listing.rows.every((row) => row['kind'] === 'cash')).toBe(true)
    expect(listing.total).toBe(10)
  })

  it('states the base currency once and leaves out every field with no value', async () => {
    const { result, listing } = await list(10)

    expect(listing.baseCurrency).toBe('EUR')
    expect(listing.rows.some((row) => 'baseCurrency' in row)).toBe(false)
    expect(textOf(result)).not.toContain('null')
  })

  it('rounds the exchange rate to six significant digits', async () => {
    const { listing } = await list(4)
    const converted = listing.rows.find((row) => row['nativeCurrency'] === 'USD')

    expect(converted?.['fxRate']).toBe(0.917_431)
  })

  it('holds a forged cursor to the largest page the tool serves', async () => {
    const { listing } = await list(300, { cursor: btoa('1:999') })

    expect(listing.rows).toHaveLength(100)
  })

  it('refuses a cursor it did not issue', async () => {
    const { result } = await list(10, { cursor: 'not-a-cursor' })

    expect(result.isError).toBe(true)
    expect(textOf(result)).toContain('cursor')
  })
})
