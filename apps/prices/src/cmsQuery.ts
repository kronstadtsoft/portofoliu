import {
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
}

const query = (params: Record<string, string>): string => new URLSearchParams(params).toString()

const readMarket = async (
  request: Requester,
  symbols: readonly string[],
  options: MarketReadOptions = {},
): Promise<StoredMarket> => {
  const rows = await readLatestMarket((path) => request('GET', path), symbols, options)
  const prices = new Map<string, PriceDoc>()
  const fxRates: FxRateDoc[] = []
  let droppedPrices = 0
  let droppedFx = 0

  for (const row of rows.prices) {
    const doc = toPrice(row)

    if (doc === null) {
      droppedPrices += 1
    } else {
      prices.set(doc.symbol, doc)
    }
  }

  for (const row of rows.fxRates) {
    const doc = toFxRate(row)

    if (doc === null) {
      droppedFx += 1
    } else {
      fxRates.push(doc)
    }
  }

  if (droppedPrices > 0 || droppedFx > 0) {
    throw new Error(
      `stored market returned malformed rows (${droppedPrices} prices, ${droppedFx} fx-rates failed decoding)`,
    )
  }

  return { prices, fxRates }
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
export { listByOwner, patchIn, query, readAllPages, readMarket }
