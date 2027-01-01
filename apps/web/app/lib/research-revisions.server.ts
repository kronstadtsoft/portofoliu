import { getSettings, type SettingsDoc } from './cms-docs.server'
import { asNumber, asRecord, asText } from './cms-json'
import { type CmsReader, readAllPages } from './cms-read.server'
import {
  anchoringStreak,
  changedCurrency,
  type PriceRow,
  priceSeriesFor,
  type ResearchVersionRow,
  type RevisionTimelineData,
  revisionSeries,
  seriesWindowStart,
} from './research-revisions'

const VERSION_PAGE = 100

const VERSION_PAGES = 20

const PRICE_PAGE = 1000

const PRICE_PAGES = 12

export interface VersionHistory {
  readonly rows: readonly ResearchVersionRow[]
  readonly truncated: boolean
}

export async function listResearchVersions(
  cms: CmsReader,
  id: string,
  ownerId: number | null,
): Promise<VersionHistory> {
  const params: Record<string, string> = {
    depth: '0',
    sort: '-updatedAt',
    'where[parent][equals]': id,
  }
  if (ownerId !== null) {
    params['where[version.owner][equals]'] = String(ownerId)
  }
  const page = await readAllPages(cms, '/api/research/versions', params, {
    limit: VERSION_PAGE,
    maxPages: VERSION_PAGES,
  })
  const rows = page.docs.flatMap((record) => {
    const doc = asRecord(record['version'])
    if (doc === null) {
      return []
    }
    return [{ savedAt: asText(record['updatedAt']) ?? asText(doc['updatedAt']), doc }]
  })
  return { rows: rows.reverse(), truncated: page.truncated }
}

export async function listPriceSeries(
  cms: CmsReader,
  symbol: string,
  fromISO: string,
): Promise<readonly PriceRow[]> {
  const page = await readAllPages(
    cms,
    '/api/prices',
    {
      depth: '0',
      sort: '-fetchedAt',
      'where[symbol][equals]': symbol,
      'where[fetchedAt][greater_than_equal]': fromISO,
    },
    { limit: PRICE_PAGE, maxPages: PRICE_PAGES },
  )
  return page.docs.flatMap((record) => {
    const fetchedAt = asText(record['fetchedAt'])
    const price = asNumber(record['price'])
    const currency = asText(record['currency'])
    return fetchedAt === null || price === null || currency === null
      ? []
      : [{ fetchedAt, price, currency }]
  })
}

export interface TimelineRequest {
  readonly id: string
  readonly ownerId: number | null
  readonly quoteSymbol: string | null
  readonly currency: string
  /** False where nothing uses the prices, which are many rows. */
  readonly withPrices?: boolean
  readonly settings?: Pick<SettingsDoc, 'anchoringStreakThreshold' | 'anchoringFlagEnabled'>
}

export async function readRevisionTimeline(
  cms: CmsReader,
  request: TimelineRequest,
): Promise<RevisionTimelineData> {
  const [history, settings] = await Promise.all([
    listResearchVersions(cms, request.id, request.ownerId),
    request.settings === undefined ? getSettings(cms) : Promise.resolve(request.settings),
  ])
  const revisions = revisionSeries(history.rows)
  const [first] = revisions
  const rows =
    request.withPrices === false ||
    request.quoteSymbol === null ||
    first === undefined ||
    revisions.length < 2
      ? []
      : await listPriceSeries(cms, request.quoteSymbol, seriesWindowStart(first.date, new Date()))
  const prices = priceSeriesFor(rows, request.currency)
  const verdict = anchoringStreak(revisions, prices, settings.anchoringStreakThreshold)
  return {
    revisions,
    prices,
    currency: request.currency,
    otherCurrency: changedCurrency(history.rows),
    streak: verdict.streak,
    flagged: settings.anchoringFlagEnabled && verdict.flagged,
    truncated: history.truncated,
  }
}
