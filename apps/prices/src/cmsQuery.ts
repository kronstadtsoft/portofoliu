import {
  asArray,
  asFiniteNumber,
  asNonEmptyString,
  asRecord,
  inBatches,
  type MarketReadOptions,
  parseJson,
  readLatestMarket,
  readPages,
} from '@portfolio/shared'
import { allDocs, type FxRateDoc, type PriceDoc, relationId, toFxRate, toPrice } from './cmsTypes'

const BAD_REQUEST = 400

type Requester = (method: string, path: string, body?: unknown) => Promise<unknown>

interface RawResponse {
  readonly status: number
  readonly ok: boolean
  readonly text: string
}

type RawRequester = (method: string, path: string, body?: unknown) => Promise<RawResponse>

interface ConfirmBatchResult {
  readonly confirmedIds: readonly number[]
  readonly failed: ReadonlyMap<number, string>
}

interface StoredMarket {
  readonly prices: ReadonlyMap<string, PriceDoc>
  readonly fxRates: readonly FxRateDoc[]
  readonly malformedSymbols: ReadonlySet<string>
  readonly malformedFxCount: number
}

const query = (params: Record<string, string>): string => new URLSearchParams(params).toString()

const malformedPriceKey = (row: unknown): string => {
  const record = asRecord(row)
  const rawSymbol = typeof record?.['symbol'] === 'string' ? record['symbol'].trim() : ''

  if (rawSymbol !== '') {
    return rawSymbol
  }

  const id = record === undefined ? undefined : asFiniteNumber(record['id'])

  return id === undefined ? 'unknown' : `price#${id}`
}

const readMarket = async (
  request: Requester,
  symbols: readonly string[],
  options: MarketReadOptions = {},
): Promise<StoredMarket> => {
  const rows = await readLatestMarket((path) => request('GET', path), symbols, options)
  const prices = new Map<string, PriceDoc>()
  const fxRates: FxRateDoc[] = []
  const malformedSymbols = new Set<string>()
  let malformedFxCount = 0

  for (const row of rows.prices) {
    const doc = toPrice(row)

    if (doc === null) {
      const key = malformedPriceKey(row)

      malformedSymbols.add(key)
      prices.delete(key)
    } else if (!malformedSymbols.has(doc.symbol)) {
      prices.set(doc.symbol, doc)
    }
  }

  for (const row of rows.fxRates) {
    const doc = toFxRate(row)

    if (doc === null) {
      malformedFxCount += 1
    } else {
      fxRates.push(doc)
    }
  }

  return { prices, fxRates, malformedSymbols, malformedFxCount }
}

const recordMalformedMarket = (market: StoredMarket, errors: string[]): void => {
  if (market.malformedSymbols.size > 0) {
    errors.push(
      `stored market returned malformed price rows for ${[...market.malformedSymbols].sort().join(', ')} (quarantined)`,
    )
  }

  if (market.malformedFxCount > 0) {
    errors.push(
      `stored market returned ${market.malformedFxCount} malformed fx-rate ${market.malformedFxCount === 1 ? 'row' : 'rows'}`,
    )
  }
}

const readAllPages = async (
  request: Requester,
  collection: string,
  params: Record<string, string>,
): Promise<readonly unknown[]> => {
  const { payloads } = await readPages((paging) =>
    request('GET', `/api/${collection}?${query({ ...params, ...paging })}`),
  )

  return payloads.flatMap(allDocs)
}

const listByOwner = async <T>(
  request: Requester,
  collection: string,
  where: Record<string, string>,
  owners: readonly number[],
  read: (doc: unknown) => T | null,
): Promise<ReadonlyMap<number, readonly T[]>> => {
  const grouped = new Map<number, T[]>(owners.map((owner) => [owner, []]))

  for (const batch of inBatches(owners)) {
    const docs = await readAllPages(request, collection, {
      ...where,
      'where[owner][in]': batch.join(','),
      depth: '0',
      sort: 'id',
    })

    for (const raw of docs) {
      const owner = relationId(asRecord(raw)?.['owner'])
      const rows = owner === undefined ? undefined : grouped.get(owner)
      const doc = rows === undefined ? null : read(raw)

      if (doc !== null) {
        rows?.push(doc)
      }
    }
  }

  return grouped
}

const extractNumericId = (value: unknown): number | undefined => {
  const numeric = asFiniteNumber(value)

  if (numeric !== undefined) {
    return numeric
  }

  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)

    return Number.isFinite(parsed) ? parsed : undefined
  }

  return undefined
}

const extractDocIds = (
  docs: readonly unknown[],
  requested: ReadonlySet<number>,
): readonly number[] => {
  const confirmed = new Set<number>()

  for (const doc of docs) {
    const id = extractNumericId(asRecord(doc)?.['id'])

    if (id !== undefined && requested.has(id)) {
      confirmed.add(id)
    }
  }

  return [...confirmed]
}

const extractBulkErrors = (
  errors: readonly unknown[] | undefined,
  fallback: string,
): { readonly byId: ReadonlyMap<number, string>; readonly fallbackMessage: string } => {
  const byId = new Map<number, string>()
  const general: string[] = []

  for (const entry of errors ?? []) {
    if (typeof entry === 'string' && entry.trim() !== '') {
      general.push(entry.trim())
    } else {
      const record = asRecord(entry)
      const message = asNonEmptyString(record?.['message'])
      const id = extractNumericId(record?.['id'])

      if (id !== undefined && message !== undefined) {
        byId.set(id, message)
      } else if (message !== undefined) {
        general.push(message)
      }
    }
  }

  return {
    byId,
    fallbackMessage: general.length > 0 ? general.join('; ') : fallback,
  }
}

const reconcilePatchBatch = (
  batch: readonly number[],
  path: string,
  response: RawResponse,
  createError: (method: string, path: string, status: number, body: string) => Error,
): ConfirmBatchResult => {
  const parsed = parseJson(response.text)

  if (response.ok) {
    if (parsed === undefined) {
      throw createError('PATCH', path, response.status, 'the response body was not JSON')
    }

    const record = asRecord(parsed)
    const docs = asArray(record?.['docs'])
    const errors = asArray(record?.['errors'])
    const requested = new Set(batch)
    const confirmedIds = docs === undefined ? [] : extractDocIds(docs, requested)

    if (confirmedIds.length === 0 && (errors === undefined || errors.length === 0)) {
      return { confirmedIds: [...batch], failed: new Map() }
    }

    const confirmed = new Set(confirmedIds)
    const { byId, fallbackMessage } = extractBulkErrors(errors, 'not confirmed by CMS')
    const failed = new Map<number, string>()

    for (const id of batch) {
      if (!confirmed.has(id)) {
        failed.set(id, byId.get(id) ?? fallbackMessage)
      }
    }

    return { confirmedIds, failed }
  }

  if (response.status === BAD_REQUEST) {
    const record = asRecord(parsed)
    const docs = asArray(record?.['docs'])

    if (docs !== undefined) {
      const requested = new Set(batch)
      const confirmedIds = extractDocIds(docs, requested)
      const confirmed = new Set(confirmedIds)
      const fallback = createError('PATCH', path, response.status, response.text).message
      const { byId, fallbackMessage } = extractBulkErrors(asArray(record?.['errors']), fallback)
      const failed = new Map<number, string>()

      for (const id of batch) {
        if (!confirmed.has(id)) {
          failed.set(id, byId.get(id) ?? fallbackMessage)
        }
      }

      return { confirmedIds, failed }
    }
  }

  throw createError('PATCH', path, response.status, response.text)
}

const patchIn = async (
  send: RawRequester,
  collection: string,
  ids: readonly number[],
  body: unknown,
  createError: (method: string, path: string, status: number, body: string) => Error,
): Promise<ConfirmBatchResult> => {
  const confirmedIds: number[] = []
  const failed = new Map<number, string>()

  for (const batch of inBatches(ids)) {
    const path = `/api/${collection}?${query({ 'where[id][in]': batch.join(','), depth: '0' })}`
    const response = await send('PATCH', path, body)
    const batchResult = reconcilePatchBatch(batch, path, response, createError)

    confirmedIds.push(...batchResult.confirmedIds)

    for (const [id, reason] of batchResult.failed) {
      failed.set(id, reason)
    }
  }

  return { confirmedIds, failed }
}

export type { ConfirmBatchResult, RawRequester, RawResponse, Requester, StoredMarket }
export { listByOwner, patchIn, query, readAllPages, readMarket, recordMalformedMarket }
