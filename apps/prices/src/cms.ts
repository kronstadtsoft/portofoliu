import { CMS_ORIGIN, type CurrencyCode, isTimeout, parseJson } from '@portfolio/shared'
import { type AlertsApi, alertsApi } from './cmsAlerts'
import type { FetchLogInput, FxRateInput, PriceInput, SnapshotInput } from './cmsInputs'
import { latestQuery, listByOwner, listLatestIn, patchIn, query, readAllPages } from './cmsQuery'
import {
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

interface CmsClient extends AlertsApi {
  readonly listUserSettings: () => Promise<readonly UserSettingsDoc[]>
  readonly listOpenHoldings: (
    owners: readonly number[],
  ) => Promise<ReadonlyMap<number, readonly HoldingDoc[]>>
  readonly listWatchedResearch: (
    owners: readonly number[],
  ) => Promise<ReadonlyMap<number, readonly ResearchDoc[]>>
  readonly getLatestPrice: (symbol: string) => Promise<PriceDoc | null>
  readonly listLatestPrices: (symbols: readonly string[]) => Promise<ReadonlyMap<string, PriceDoc>>
  readonly createPrice: (input: PriceInput) => Promise<PriceDoc>
  readonly getLatestFxRate: (base: CurrencyCode, quote: CurrencyCode) => Promise<FxRateDoc | null>
  readonly listLatestFxRates: (
    base: CurrencyCode,
    quotes: readonly CurrencyCode[],
  ) => Promise<ReadonlyMap<string, FxRateDoc>>
  readonly createFxRate: (input: FxRateInput) => Promise<FxRateDoc>
  readonly confirmRows: (
    collection: ConfirmableCollection,
    ids: readonly number[],
    checkedAt: string,
  ) => Promise<void>
  readonly getSnapshotForDate: (owner: number, date: string) => Promise<SnapshotDoc | null>
  readonly createSnapshot: (input: SnapshotInput) => Promise<SnapshotDoc>
  readonly updateSnapshot: (id: number, input: SnapshotInput) => Promise<SnapshotDoc>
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
    listUserSettings: async () =>
      (await readAllPages(request, 'user-settings', { depth: '1', sort: 'owner' }))
        .map(toUserSettings)
        .filter((settings): settings is UserSettingsDoc => settings !== null),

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

    getLatestPrice: async (symbol) =>
      toPrice(
        firstDoc(
          await request(
            'GET',
            `/api/prices?${latestQuery({ 'where[symbol][equals]': symbol }, 1)}`,
          ),
        ),
      ),

    listLatestPrices: (symbols) => listLatestIn(request, 'prices', 'symbol', symbols, {}, toPrice),

    createPrice: (input) =>
      write('POST', '/api/prices', input, toPrice, `a price for ${input.symbol}`),

    getLatestFxRate: async (base, quote) =>
      toFxRate(
        firstDoc(
          await request(
            'GET',
            `/api/fx-rates?${latestQuery(
              { 'where[base][equals]': base, 'where[quote][equals]': quote },
              1,
            )}`,
          ),
        ),
      ),

    listLatestFxRates: (base, quotes) =>
      listLatestIn(request, 'fx-rates', 'quote', quotes, { 'where[base][equals]': base }, toFxRate),

    createFxRate: (input) =>
      write('POST', '/api/fx-rates', input, toFxRate, `the ${input.base}/${input.quote} rate`),

    confirmRows: (collection, ids, checkedAt) => patchIn(request, collection, ids, { checkedAt }),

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

export type { CmsClient, ConfirmableCollection }
export { CmsError, createCmsClient }
