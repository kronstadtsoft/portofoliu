import {
  asFiniteNumber,
  asRecord,
  inBatches,
  type MarketReadOptions,
  readLatestMarket,
  readPages,
} from '@portfolio/shared'
import { allDocs, type FxRateDoc, type PriceDoc, relationId, toFxRate, toPrice } from './cmsTypes'

type Requester = (method: string, path: string, body?: unknown) => Promise<unknown>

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

const patchIn = async (
  request: Requester,
  collection: string,
  ids: readonly number[],
  body: unknown,
): Promise<void> => {
  for (const batch of inBatches(ids)) {
    await request(
      'PATCH',
      `/api/${collection}?${query({ 'where[id][in]': batch.join(','), depth: '0' })}`,
      body,
    )
  }
}

export type { Requester, StoredMarket }
export { listByOwner, patchIn, query, readAllPages, readMarket, recordMalformedMarket }
