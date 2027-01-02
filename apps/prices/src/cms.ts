import {
  asFiniteNumber,
  asNonEmptyString,
  asRecord,
  CMS_ORIGIN,
  type CurrencyCode,
  type DaySeries,
  isTimeout,
  type Payouts,
  parseJson,
} from '@portfolio/shared'
import { type AlertsApi, alertsApi } from './cmsAlerts'
import type { FetchLogInput, FxRateInput, PriceInput, SnapshotInput } from './cmsInputs'
import {
  type ConfirmBatchResult,
  listByOwner,
  patchIn,
  query,
  readAllPages,
  readMarket,
  type StoredMarket,
} from './cmsQuery'
import {
  allDocs,
  type FetchLogDoc,
  type FxRateDoc,
  firstDoc,
  type HoldingDoc,
  type PriceDoc,
  type ResearchDoc,
  type SnapshotDoc,
  toFetchLog,
  toFxRate,
  toHolding,
  toPrice,
  toResearch,
  toSnapshot,
  toUserSettings,
  type UserSettingsDoc,
  writtenDoc,
} from './cmsTypes'

const ERROR_BODY_EXCERPT = 300

const CMS_TIMEOUT_MS = 5000

type ConfirmableCollection = 'prices' | 'fx-rates'

interface Sent {
  readonly response: Response
  readonly text: string
}

interface StoredHistory {
  readonly id: number
  readonly symbol: string
}

interface CmsClient extends AlertsApi {
  readonly listUserSettings: (owner?: number | null) => Promise<readonly UserSettingsDoc[]>
  /** Reads a list of one member's rows. The path already has a query. */
  readonly readOwned: (owner: number, path: string) => Promise<unknown>
  readonly listOpenHoldings: (
    owners: readonly number[],
  ) => Promise<ReadonlyMap<number, readonly HoldingDoc[]>>
  readonly listWatchedResearch: (
    owners: readonly number[],
  ) => Promise<ReadonlyMap<number, readonly ResearchDoc[]>>
  readonly latestMarket: (
    symbols: readonly string[],
    options?: { readonly rates?: boolean },
  ) => Promise<StoredMarket>
  readonly createPrice: (input: PriceInput) => Promise<PriceDoc>
  readonly createFxRate: (input: FxRateInput) => Promise<FxRateDoc>
  readonly confirmRows: (
    collection: ConfirmableCollection,
    ids: readonly number[],
    checkedAt: string,
  ) => Promise<ConfirmBatchResult>
  readonly getSnapshotForDate: (owner: number, date: string) => Promise<SnapshotDoc | null>
  readonly createSnapshot: (input: SnapshotInput) => Promise<SnapshotDoc>
  readonly updateSnapshot: (id: number, input: SnapshotInput) => Promise<SnapshotDoc>
  /** The id of every stored daily series, by its name. */
  readonly listHistoryIds: () => Promise<ReadonlyMap<string, number>>
  /** Writes a daily series whole, over the row `id` when there is one. */
  readonly writeHistory: (id: number | undefined, series: string, days: DaySeries) => Promise<void>
  /** Every symbol a holding follows or followed, sold ones included. */
  readonly listHeldSymbols: () => Promise<readonly string[]>
  /** The stored daily prices, without their days, the oldest first. */
  readonly listPriceHistories: () => Promise<readonly StoredHistory[]>
  readonly writePriceHistory: (
    id: number | undefined,
    history: {
      readonly symbol: string
      readonly currency: CurrencyCode
      readonly days: DaySeries
      readonly payouts: Payouts
    },
  ) => Promise<void>
  readonly logFetch: (entry: FetchLogInput) => Promise<void>
  readonly listFetchFailuresSince: (since: string) => Promise<readonly FetchLogDoc[]>
}

class CmsError extends Error {
  readonly status: number

  constructor(method: string, path: string, status: number, body: string, options?: ErrorOptions) {
    super(`${method} ${path} failed with ${status}: ${body.slice(0, ERROR_BODY_EXCERPT)}`, options)
    this.name = 'CmsError'
    this.status = status
  }
}

const requestSignal = (deadline: AbortSignal | undefined): AbortSignal => {
  const timeout = AbortSignal.timeout(CMS_TIMEOUT_MS)

  return deadline === undefined ? timeout : AbortSignal.any([timeout, deadline])
}

const createCmsClient = (cms: Fetcher, apiKey: string, deadline?: AbortSignal): CmsClient => {
  let retryLeft = deadline !== undefined

  const send = async (method: string, path: string, body: unknown): Promise<Sent> => {
    const response = await cms.fetch(`${CMS_ORIGIN}${path}`, {
      method,
      headers: {
        authorization: `users API-Key ${apiKey}`,
        'content-type': 'application/json',
      },
      signal: requestSignal(deadline),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })

    return { response, text: await response.text() }
  }

  const sendRetrying = async (method: string, path: string, body: unknown): Promise<Sent> => {
    try {
      return await send(method, path, body)
    } catch (error) {
      // A timed-out write may still have landed, so only reads repeat. One retry per run covers a
      // cold CMS without doubling every read of a stuck one.
      if (!retryLeft || method !== 'GET' || !isTimeout(error) || deadline?.aborted === true) {
        throw error
      }

      retryLeft = false

      return send(method, path, body)
    }
  }

  const request = async (method: string, path: string, body?: unknown): Promise<unknown> => {
    const { response, text } = await sendRetrying(method, path, body)

    if (!response.ok) {
      throw new CmsError(method, path, response.status, text)
    }

    const parsed = parseJson(text)

    if (parsed === undefined) {
      throw new CmsError(method, path, response.status, 'the response body was not JSON')
    }

    return parsed
  }

  const write = async <T>(
    method: string,
    path: string,
    body: unknown,
    read: (value: unknown) => T | null,
    what: string,
  ): Promise<T> => {
    const doc = read(writtenDoc(await request(method, path, body)))

    if (doc === null) {
      throw new Error(`the CMS accepted ${what} but returned no readable document`)
    }

    return doc
  }

  return {
    ...alertsApi(request),

    // Every tenant's thresholds in one query. The agent reads across tenants, which is
    // the whole reason `user-settings` is a collection and not fields on `users`.
    //
    // `depth: 1` resolves the `owner` relationship, which is how the run learns the
    // address a member's alert mail goes to — one joined read instead of one `users`
    // fetch per tenant.
    listUserSettings: async (owner) =>
      (
        await readAllPages(request, 'user-settings', {
          depth: '1',
          sort: 'owner',
          ...(owner === undefined || owner === null
            ? {}
            : { 'where[owner][equals]': String(owner) }),
        })
      )
        .map(toUserSettings)
        .filter((settings): settings is UserSettingsDoc => settings !== null),

    // The key of this worker reads every member, so the owner is never left to the caller's path.
    readOwned: (owner, path) =>
      request('GET', `${path}&${query({ 'where[owner][equals]': String(owner) })}`),

    listOpenHoldings: (owners) =>
      listByOwner(request, 'holdings', { 'where[closedAt][exists]': 'false' }, owners, toHolding),

    listWatchedResearch: (owners) =>
      listByOwner(
        request,
        'research',
        { 'where[quoteSymbol][exists]': 'true' },
        owners,
        toResearch,
      ),

    latestMarket: (symbols, options) => readMarket(request, symbols, options),

    createPrice: (input) =>
      write('POST', '/api/prices', input, toPrice, `a price for ${input.symbol}`),

    createFxRate: (input) =>
      write('POST', '/api/fx-rates', input, toFxRate, `the ${input.base}/${input.quote} rate`),

    confirmRows: (collection, ids, checkedAt) =>
      patchIn(
        async (method, path, body) => {
          const { response, text } = await sendRetrying(method, path, body)

          return { status: response.status, ok: response.ok, text }
        },
        collection,
        ids,
        { checkedAt },
        (method, path, status, body) => new CmsError(method, path, status, body),
      ),

    getSnapshotForDate: async (owner, date) =>
      toSnapshot(
        firstDoc(
          await request(
            'GET',
            `/api/snapshots?${query({
              'where[date][equals]': date,
              'where[owner][equals]': String(owner),
              depth: '0',
              limit: '1',
            })}`,
          ),
        ),
      ),

    createSnapshot: (input) =>
      write('POST', '/api/snapshots', input, toSnapshot, `the ${input.date} snapshot`),

    updateSnapshot: (id, input) =>
      write('PATCH', `/api/snapshots/${id}`, input, toSnapshot, `the update to snapshot ${id}`),

    listHistoryIds: async () =>
      new Map(
        allDocs(
          await request('GET', '/api/market-history?depth=0&limit=100&select[series]=true'),
        ).flatMap((doc) => {
          const record = asRecord(doc)
          const series = asNonEmptyString(record?.['series'])
          const id = asFiniteNumber(record?.['id'])

          return series === undefined || id === undefined ? [] : [[series, id] as const]
        }),
      ),

    // `select` keeps the answer from sending the whole series back.
    writeHistory: async (id, series, days) => {
      const path = `/api/market-history${id === undefined ? '' : `/${id}`}?select[series]=true`

      await request(id === undefined ? 'POST' : 'PATCH', path, { series, days })
    },

    listHeldSymbols: async () => {
      const docs = await readAllPages(request, 'holdings', {
        'where[valuation][equals]': 'price-feed',
        'where[symbol][exists]': 'true',
        'select[symbol]': 'true',
        depth: '0',
        sort: 'id',
      })

      return [
        ...new Set(
          docs.flatMap((doc) => {
            const symbol = asNonEmptyString(asRecord(doc)?.['symbol'])?.trim()

            return symbol === undefined || symbol === '' ? [] : [symbol]
          }),
        ),
      ]
    },

    listPriceHistories: async () =>
      (
        await readAllPages(request, 'price-history', {
          'select[symbol]': 'true',
          depth: '0',
          sort: 'updatedAt',
        })
      ).flatMap((doc) => {
        const record = asRecord(doc)
        const symbol = asNonEmptyString(record?.['symbol'])
        const id = asFiniteNumber(record?.['id'])

        return symbol === undefined || id === undefined ? [] : [{ id, symbol }]
      }),

    writePriceHistory: async (id, history) => {
      const path = `/api/price-history${id === undefined ? '' : `/${id}`}?select[symbol]=true`

      await request(id === undefined ? 'POST' : 'PATCH', path, history)
    },

    logFetch: async (entry) => {
      await request('POST', '/api/price-fetch-log', entry)
    },

    listFetchFailuresSince: async (since) =>
      (
        await readAllPages(request, 'price-fetch-log', {
          'where[ok][equals]': 'false',
          'where[at][greater_than_equal]': since,
          sort: 'at',
          depth: '0',
        })
      )
        .map(toFetchLog)
        .filter((row): row is FetchLogDoc => row !== null),
  }
}

export type { ConfirmBatchResult } from './cmsQuery'
export type { CmsClient, ConfirmableCollection, StoredHistory }
export { CmsError, createCmsClient }
