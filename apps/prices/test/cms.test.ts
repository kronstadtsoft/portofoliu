import { CMS_ORIGIN, MARKET_LATEST_PATH } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { CmsError, createCmsClient } from '../src/cms'

const API_KEY = 'test-api-key-not-a-real-secret'

interface Capture {
  readonly method: string
  readonly path: string
  readonly search: URLSearchParams
  readonly authorization: string | null
  readonly frontDoor: string | null
  readonly body: unknown
  readonly hasSignal: boolean
}

interface Reply {
  readonly status?: number
  readonly body: unknown
}

const stubFetcher = (
  replies: readonly Reply[] | ((search: URLSearchParams) => Reply),
  calls: Capture[],
): { readonly fetcher: Fetcher } => {
  let index = 0

  const fetcher = {
    fetch: async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const request = new Request(input as RequestInfo, init as RequestInit)
      const url = new URL(request.url)
      const raw = await request.text()
      const reply =
        typeof replies === 'function'
          ? replies(url.searchParams)
          : replies[Math.min(index, replies.length - 1)]

      index += 1
      calls.push({
        method: request.method,
        path: url.pathname,
        search: url.searchParams,
        authorization: request.headers.get('authorization'),
        frontDoor: request.headers.get('x-signup-secret'),
        body: raw === '' ? undefined : (JSON.parse(raw) as unknown),
        hasSignal: init?.signal !== undefined && init.signal !== null,
      })

      return new Response(JSON.stringify(reply?.body ?? {}), {
        status: reply?.status ?? 200,
        headers: { 'content-type': 'application/json' },
      })
    },
  }

  return { fetcher: fetcher as unknown as Fetcher }
}

describe('createCmsClient', () => {
  it('addresses the CMS through the binding with the agent API key', async () => {
    const calls: Capture[] = []
    const { fetcher } = stubFetcher([{ body: { docs: [] } }], calls)

    await createCmsClient(fetcher, API_KEY).listUserSettings()

    expect(calls[0]?.method).toBe('GET')
    expect(calls[0]?.path).toBe('/api/user-settings')
    expect(calls[0]?.authorization).toBe(`users API-Key ${API_KEY}`)
    expect(calls[0]?.frontDoor).toBeNull()
    expect(new URL(`${CMS_ORIGIN}/api/user-settings`).origin).toBe(CMS_ORIGIN)
  })

  it("reads every tenant's thresholds in one query, ordered by owner", async () => {
    const calls: Capture[] = []
    const { fetcher } = stubFetcher(
      [
        {
          body: {
            docs: [
              {
                id: 1,
                owner: { id: 1, status: 'active' },
                baseCurrency: 'RON',
                priceStaleAfterMinutes: 90,
              },
              { id: 2, owner: { id: 4, status: 'active' } },
            ],
          },
        },
      ],
      calls,
    )
    const tenants = await createCmsClient(fetcher, API_KEY).listUserSettings()

    expect(calls[0]?.search.get('sort')).toBe('owner')
    expect(tenants).toHaveLength(2)
    expect(tenants[0]).toMatchObject({ owner: 1, baseCurrency: 'RON', priceStaleAfterMinutes: 90 })
    expect(tenants[1]).toMatchObject({ owner: 4, baseCurrency: 'EUR', fxStaleAfterHours: 36 })
  })

  it('reads every page of settings, so no member past the first page drops out', async () => {
    const calls: Capture[] = []
    const { fetcher } = stubFetcher(
      [
        { body: { docs: [{ id: 1, owner: { id: 1, status: 'active' } }], hasNextPage: true } },
        { body: { docs: [{ id: 2, owner: { id: 4, status: 'active' } }], hasNextPage: false } },
      ],
      calls,
    )
    const tenants = await createCmsClient(fetcher, API_KEY).listUserSettings()

    expect(calls.map((call) => call.search.get('page'))).toEqual(['1', '2'])
    expect(tenants.map((tenant) => tenant.owner)).toEqual([1, 4])
  })

  it('processes only members whose account is active', async () => {
    const calls: Capture[] = []
    const { fetcher } = stubFetcher(
      [
        {
          body: {
            docs: [
              { id: 1, owner: { id: 1, status: 'active', email: 'a@example.invalid' } },
              { id: 2, owner: { id: 2, status: 'suspended', email: 'b@example.invalid' } },
              { id: 3, owner: { id: 3, status: 'suspended', email: 'c@example.invalid' } },
              { id: 4, owner: { id: 4, status: 'suspended', email: 'd@example.invalid' } },
              { id: 5, owner: 5 },
            ],
          },
        },
      ],
      calls,
    )
    const tenants = await createCmsClient(fetcher, API_KEY).listUserSettings()

    expect(tenants.map((tenant) => [tenant.owner, tenant.ownerEmail])).toEqual([
      [1, 'a@example.invalid'],
    ])
  })

  it('drops a settings row whose owner cannot be read', async () => {
    const calls: Capture[] = []
    const { fetcher } = stubFetcher([{ body: { docs: [{ id: 1, baseCurrency: 'EUR' }] } }], calls)

    expect(await createCmsClient(fetcher, API_KEY).listUserSettings()).toEqual([])
  })

  it('puts an abort signal on every request', async () => {
    const calls: Capture[] = []
    const { fetcher } = stubFetcher([{ body: { docs: [] } }], calls)

    await createCmsClient(fetcher, API_KEY).listOpenHoldings([1])

    expect(calls[0]?.hasSignal).toBe(true)
  })

  it('asks only for open holdings', async () => {
    const calls: Capture[] = []
    const { fetcher } = stubFetcher([{ body: { docs: [] } }], calls)

    await createCmsClient(fetcher, API_KEY).listOpenHoldings([4, 9])

    expect(calls[0]?.path).toBe('/api/holdings')
    expect(calls[0]?.search.get('where[closedAt][exists]')).toBe('false')
  })

  it('asks only for research notes that carry a quote symbol', async () => {
    const calls: Capture[] = []
    const { fetcher } = stubFetcher([{ body: { docs: [] } }], calls)

    await createCmsClient(fetcher, API_KEY).listWatchedResearch([4, 9])

    expect(calls[0]?.path).toBe('/api/research')
    expect(calls[0]?.search.get('where[quoteSymbol][exists]')).toBe('true')
    expect(calls[0]?.frontDoor).toBeNull()
  })

  it('drops a research note whose quote symbol is blank', async () => {
    const calls: Capture[] = []
    const { fetcher } = stubFetcher(
      [
        {
          body: {
            docs: [
              { id: 1, owner: 1, company: 'Sanofi', quoteSymbol: ' SNN.RO ' },
              { id: 2, owner: 1, company: 'No feed', quoteSymbol: '  ' },
              { id: 3, owner: 1, company: 'Absent' },
            ],
          },
        },
      ],
      calls,
    )
    const notes = await createCmsClient(fetcher, API_KEY).listWatchedResearch([1])

    expect(notes.get(1)).toEqual([
      { id: 1, company: 'Sanofi', quoteSymbol: 'SNN.RO', buyZone: null },
    ])
  })

  it('reads the stored prices and rates in one market request', async () => {
    const calls: Capture[] = []
    const { fetcher } = stubFetcher(
      [
        {
          body: {
            prices: [priceRow('AAPL', 310), priceRow('ASML.AS', 1434)],
            fxRates: [
              {
                id: 3,
                base: 'EUR',
                quote: 'USD',
                rate: 1.1485,
                source: 'frankfurter',
                fetchedAt: '2026-07-31T00:00:00.000Z',
                checkedAt: '2026-07-31T16:10:00.000Z',
              },
            ],
          },
        },
      ],
      calls,
    )
    const latest = await createCmsClient(fetcher, API_KEY).latestMarket(['ASML.AS', 'AAPL', 'GONE'])

    expect(calls).toHaveLength(1)
    expect(calls[0]?.path).toBe(MARKET_LATEST_PATH)
    expect(calls[0]?.search.get('symbols')).toBe('AAPL,ASML.AS,GONE')
    expect(latest.prices.get('AAPL')?.price).toBe(310)
    expect(latest.prices.get('ASML.AS')?.price).toBe(1434)
    expect(latest.prices.has('GONE')).toBe(false)
    expect(latest.fxRates.map((rate) => [rate.base, rate.quote, rate.checkedAt])).toEqual([
      ['EUR', 'USD', '2026-07-31T16:10:00.000Z'],
    ])
  })

  it('splits a long symbol list into requests of 500', async () => {
    const calls: Capture[] = []
    const { fetcher } = stubFetcher([{ body: { prices: [], fxRates: [] } }], calls)
    const symbols = Array.from({ length: 600 }, (_, index) => `S${String(index).padStart(3, '0')}`)

    await createCmsClient(fetcher, API_KEY).latestMarket(symbols)

    expect(calls.map((call) => call.search.get('symbols')?.split(',').length)).toEqual([500, 100])
  })

  it('spends no subrequest when there is nothing to confirm', async () => {
    const calls: Capture[] = []
    const { fetcher } = stubFetcher([{ body: { docs: [] } }], calls)

    await createCmsClient(fetcher, API_KEY).confirmRows('prices', [], '2026-08-01T01:00:00.000Z')

    expect(calls).toHaveLength(0)
  })

  it('confirms rows in one bulk patch that carries only checkedAt', async () => {
    const calls: Capture[] = []
    const { fetcher } = stubFetcher(
      [{ body: { docs: [{ id: 42 }, { id: 43 }], errors: [] } }],
      calls,
    )

    const result = await createCmsClient(fetcher, API_KEY).confirmRows(
      'prices',
      [42, 43],
      '2026-08-01T01:00:00.000Z',
    )

    expect(calls).toHaveLength(1)
    expect(calls[0]?.method).toBe('PATCH')
    expect(calls[0]?.path).toBe('/api/prices')
    expect(calls[0]?.search.get('where[id][in]')).toBe('42,43')
    expect(calls[0]?.search.get('depth')).toBe('0')
    expect(calls[0]?.body).toEqual({ checkedAt: '2026-08-01T01:00:00.000Z' })
    expect(result.confirmedIds).toEqual([42, 43])
    expect(result.failed.size).toBe(0)
  })

  it('does NOT blanket-confirm when HTTP 200 returns empty docs and empty errors', async () => {
    const calls: Capture[] = []
    const { fetcher } = stubFetcher([{ body: { docs: [], errors: [] } }], calls)

    const result = await createCmsClient(fetcher, API_KEY).confirmRows(
      'prices',
      [42, 43],
      '2026-08-01T01:00:00.000Z',
    )

    expect(result.confirmedIds).toEqual([])
    expect(result.failed).toEqual(
      new Map([
        [42, 'not confirmed by CMS'],
        [43, 'not confirmed by CMS'],
      ]),
    )
  })

  it('confirms rates through the fx-rates collection', async () => {
    const calls: Capture[] = []
    const { fetcher } = stubFetcher([{ body: { docs: [{ id: 7 }], errors: [] } }], calls)

    const result = await createCmsClient(fetcher, API_KEY).confirmRows(
      'fx-rates',
      [7],
      '2026-08-01T01:00:00.000Z',
    )

    expect(calls[0]?.path).toBe('/api/fx-rates')
    expect(calls[0]?.search.get('where[id][in]')).toBe('7')
    expect(result.confirmedIds).toEqual([7])
  })

  it('reconciles per-row results when a bulk confirmation returns HTTP 400 with docs and errors', async () => {
    const calls: Capture[] = []
    const succeededIds = Array.from({ length: 18 }, (_, index) => index + 1)
    const allIds = [...succeededIds, 19]
    const { fetcher } = stubFetcher(
      [
        {
          status: 400,
          body: {
            docs: succeededIds.map((id) => ({ id })),
            errors: [{ id: 19, message: 'The following field is invalid: symbol' }],
          },
        },
      ],
      calls,
    )

    const result = await createCmsClient(fetcher, API_KEY).confirmRows(
      'prices',
      allIds,
      '2026-08-01T01:00:00.000Z',
    )

    expect(result.confirmedIds).toEqual(succeededIds)
    expect(result.failed).toEqual(new Map([[19, 'The following field is invalid: symbol']]))
  })

  it('throws CmsError when a 400 bulk confirmation carries no docs array or on non-400 failure', async () => {
    const calls: Capture[] = []
    const { fetcher: noDocs } = stubFetcher(
      [{ status: 400, body: { errors: [{ message: 'Invalid query' }] } }],
      calls,
    )
    const { fetcher: serverError } = stubFetcher(
      [{ status: 500, body: { docs: [], errors: [{ id: 42, message: 'D1 unavailable' }] } }],
      calls,
    )

    await expect(
      createCmsClient(noDocs, API_KEY).confirmRows('prices', [42], '2026-08-01T01:00:00.000Z'),
    ).rejects.toBeInstanceOf(CmsError)
    await expect(
      createCmsClient(serverError, API_KEY).confirmRows('prices', [42], '2026-08-01T01:00:00.000Z'),
    ).rejects.toBeInstanceOf(CmsError)
  })

  it('sends the snapshot counts as top-level fields', async () => {
    const calls: Capture[] = []
    const { fetcher } = stubFetcher(
      [{ body: { doc: { id: 1, date: '2026-08-01T00:00:00.000Z', totalValue: 1000 } } }],
      calls,
    )

    await createCmsClient(fetcher, API_KEY).createSnapshot({
      owner: 1,
      date: '2026-08-01T00:00:00.000Z',
      baseCurrency: 'EUR',
      totalValue: 1000,
      valuedCount: 4,
      unvaluedCount: 1,
      breakdown: { holdings: [] },
    })

    expect(calls[0]?.method).toBe('POST')
    expect(calls[0]?.path).toBe('/api/snapshots')
    expect(calls[0]?.body).toMatchObject({ valuedCount: 4, unvaluedCount: 1 })
  })

  it('reads the counts back off a stored snapshot', async () => {
    const calls: Capture[] = []
    const { fetcher } = stubFetcher(
      [
        {
          body: {
            docs: [
              {
                id: 8,
                date: '2026-08-01T00:00:00.000Z',
                baseCurrency: 'EUR',
                totalValue: 1000,
                valuedCount: 4,
                unvaluedCount: 1,
              },
            ],
          },
        },
      ],
      calls,
    )
    const snapshot = await createCmsClient(fetcher, API_KEY).getSnapshotForDate(
      1,
      '2026-08-01T00:00:00.000Z',
    )

    expect(calls[0]?.search.get('where[owner][equals]')).toBe('1')
    expect(snapshot?.unvaluedCount).toBe(1)
    expect(snapshot?.valuedCount).toBe(4)
  })

  it('leaves the counts null on a row written before they existed', async () => {
    const calls: Capture[] = []
    const { fetcher } = stubFetcher(
      [{ body: { docs: [{ id: 8, date: '2026-08-01T00:00:00.000Z', totalValue: 1000 }] } }],
      calls,
    )
    const snapshot = await createCmsClient(fetcher, API_KEY).getSnapshotForDate(
      1,
      '2026-08-01T00:00:00.000Z',
    )

    expect(snapshot?.unvaluedCount).toBeNull()
  })

  it('patches an existing snapshot by id', async () => {
    const calls: Capture[] = []
    const { fetcher } = stubFetcher([{ body: { doc: { id: 8, totalValue: 1000 } } }], calls)

    await createCmsClient(fetcher, API_KEY).updateSnapshot(8, {
      owner: 1,
      date: '2026-08-01T00:00:00.000Z',
      baseCurrency: 'EUR',
      totalValue: 1000,
      valuedCount: 4,
      unvaluedCount: 1,
      breakdown: {},
    })

    expect(calls[0]?.method).toBe('PATCH')
    expect(calls[0]?.path).toBe('/api/snapshots/8')
  })

  it('carries checkedAt onto a written fx row', async () => {
    const calls: Capture[] = []
    const { fetcher } = stubFetcher(
      [
        {
          body: {
            doc: {
              id: 2,
              base: 'EUR',
              quote: 'USD',
              rate: 1.1485,
              fetchedAt: '2026-07-31T00:00:00.000Z',
              checkedAt: '2026-08-01T01:00:00.000Z',
            },
          },
        },
      ],
      calls,
    )
    const created = await createCmsClient(fetcher, API_KEY).createFxRate({
      base: 'EUR',
      quote: 'USD',
      rate: 1.1485,
      source: 'frankfurter',
      fetchedAt: '2026-07-31T00:00:00.000Z',
      checkedAt: '2026-08-01T01:00:00.000Z',
    })

    expect(calls[0]?.body).toMatchObject({ checkedAt: '2026-08-01T01:00:00.000Z' })
    expect(created.checkedAt).toBe('2026-08-01T01:00:00.000Z')
  })

  it('turns a non-2xx answer into a CmsError carrying the status', async () => {
    const calls: Capture[] = []
    const { fetcher } = stubFetcher([{ status: 500, body: { errors: ['unique'] } }], calls)

    await expect(
      createCmsClient(fetcher, API_KEY).createPrice({
        symbol: 'AAPL',
        price: 300,
        currency: 'USD',
        source: 'yahoo',
        fetchedAt: '2026-08-01T00:30:00.000Z',
        checkedAt: '2026-08-01T01:00:00.000Z',
      }),
    ).rejects.toBeInstanceOf(CmsError)
  })
})

const timeoutError = (): DOMException =>
  new DOMException('The operation was aborted due to timeout', 'TimeoutError')

const timingOutFetcher = (
  timesOut: readonly boolean[],
): { readonly fetcher: Fetcher; readonly methods: readonly string[] } => {
  const methods: string[] = []

  const fetcher = {
    fetch: (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const call = methods.length

      methods.push(init?.method ?? 'GET')

      if (timesOut[call] === true) {
        return Promise.reject(timeoutError())
      }

      return Promise.resolve(
        Response.json({ docs: [{ id: 1, owner: { id: 7, status: 'active' } }] }),
      )
    },
  }

  return { fetcher: fetcher as unknown as Fetcher, methods }
}

const RUN_DEADLINE = new AbortController().signal

const PRICE = {
  symbol: 'AAPL',
  price: 300,
  currency: 'USD',
  source: 'yahoo',
  fetchedAt: '2026-08-01T00:30:00.000Z',
  checkedAt: '2026-08-01T01:00:00.000Z',
} as const

describe('a CMS request that times out', () => {
  it('asks again once when a read times out', async () => {
    const { fetcher, methods } = timingOutFetcher([true])

    const tenants = await createCmsClient(fetcher, API_KEY, RUN_DEADLINE).listUserSettings()

    expect(methods).toEqual(['GET', 'GET'])
    expect(tenants.map((tenant) => tenant.owner)).toEqual([7])
  })

  it('gives up on a read that times out twice', async () => {
    const { fetcher, methods } = timingOutFetcher([true, true])

    await expect(
      createCmsClient(fetcher, API_KEY, RUN_DEADLINE).listUserSettings(),
    ).rejects.toThrow('aborted due to timeout')
    expect(methods).toEqual(['GET', 'GET'])
  })

  it('spends its one retry on the first read that times out', async () => {
    const { fetcher, methods } = timingOutFetcher([true, false, true])
    const client = createCmsClient(fetcher, API_KEY, RUN_DEADLINE)

    await client.listUserSettings()

    await expect(client.listUserSettings()).rejects.toThrow('aborted due to timeout')
    expect(methods).toEqual(['GET', 'GET', 'GET'])
  })

  it('never repeats a write, which may have landed', async () => {
    const { fetcher, methods } = timingOutFetcher([true])

    await expect(
      createCmsClient(fetcher, API_KEY, RUN_DEADLINE).createPrice(PRICE),
    ).rejects.toThrow('aborted due to timeout')
    expect(methods).toEqual(['POST'])
  })

  it('does not ask again on a client that runs past the deadline', async () => {
    const { fetcher, methods } = timingOutFetcher([true])

    await expect(createCmsClient(fetcher, API_KEY).listUserSettings()).rejects.toThrow(
      'aborted due to timeout',
    )
    expect(methods).toEqual(['GET'])
  })

  it('does not ask again once the run deadline has passed', async () => {
    const { fetcher, methods } = timingOutFetcher([true])
    const deadline = AbortSignal.abort(timeoutError())

    await expect(createCmsClient(fetcher, API_KEY, deadline).listUserSettings()).rejects.toThrow(
      'aborted due to timeout',
    )
    expect(methods).toEqual(['GET'])
  })
})

const priceRow = (symbol: string, price: number) => ({
  id: 1,
  symbol,
  price,
  currency: 'USD',
  source: 'yahoo',
  fetchedAt: '2026-08-01T00:30:00.000Z',
  checkedAt: '2026-08-01T01:00:00.000Z',
})

describe('a list past 50 values', () => {
  it('confirms 120 rows in patches of 50, 50 and 20 ids, each carrying checkedAt', async () => {
    const calls: Capture[] = []
    const ids = Array.from({ length: 120 }, (_, index) => index + 1)
    const { fetcher } = stubFetcher(
      [
        { body: { docs: ids.slice(0, 50).map((id) => ({ id })), errors: [] } },
        { body: { docs: ids.slice(50, 100).map((id) => ({ id })), errors: [] } },
        { body: { docs: ids.slice(100, 120).map((id) => ({ id })), errors: [] } },
      ],
      calls,
    )

    const result = await createCmsClient(fetcher, API_KEY).confirmRows(
      'prices',
      ids,
      '2026-08-01T01:00:00.000Z',
    )

    expect(result.confirmedIds).toEqual(ids)
    expect(result.failed.size).toBe(0)
    expect(
      calls.map((call) => {
        const batch = call.search.get('where[id][in]')?.split(',') ?? []

        return [call.method, batch.length, batch[0], batch.at(-1), call.body]
      }),
    ).toEqual([
      ['PATCH', 50, '1', '50', { checkedAt: '2026-08-01T01:00:00.000Z' }],
      ['PATCH', 50, '51', '100', { checkedAt: '2026-08-01T01:00:00.000Z' }],
      ['PATCH', 20, '101', '120', { checkedAt: '2026-08-01T01:00:00.000Z' }],
    ])
  })
})
