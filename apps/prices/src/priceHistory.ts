import {
  type DaySeries,
  describeError,
  INDEX_HISTORY_YEARS,
  MS_PER_DAY,
  utcDay,
} from '@portfolio/shared'
import { fetchYahooHistory, type QuoteHistory, resolveInstrument } from '@portfolio/shared/quotes'
import { type CmsClient, createCmsClient } from './cms'
import { log } from './log'
import { DAYS_PER_YEAR, withoutNoise } from './marketHistory'
import { CMS_WRITE_CONCURRENCY, mapLimited, waitFor } from './pool'

/** Three requests each, and one run may make a thousand. The rest has its turn the next night. */
const SYMBOLS_PER_NIGHT = 250

/** What is kept for symbols that have a history, so that others without any answer cannot block them. */
const STORED_PER_NIGHT = 125

/** Each of these answers is large, and the prices of the day come from the same source. */
const PAUSE_MS = 250

/** A little-traded share misses many days, and a weekly series has 52 a year. */
const LEAST_DAYS_PER_YEAR = 100

const OLDEST_LAST_DAY = 10

/** How much later than expected a series may start: a long holiday, or a first week of trading. */
const LATEST_START_DAYS = 30

const daysBetween = (from: string, to: string): number =>
  (Date.parse(to) - Date.parse(from)) / MS_PER_DAY

/** Whether an answer is the whole daily history, so that it may replace the one that is stored. */
const isWhole = ({ days, tradedSince }: QuoteHistory, today: string): boolean => {
  const sorted = Object.keys(days).sort()
  const [first, last] = [sorted[0], sorted.at(-1)]

  if (first === undefined || last === undefined) {
    return false
  }

  const asked = utcDay(Date.parse(today) - INDEX_HISTORY_YEARS * DAYS_PER_YEAR * MS_PER_DAY)
  const expected = tradedSince !== null && tradedSince > asked ? tradedSince : asked

  return (
    // Without the first day of trading, a late start can also be a short answer.
    daysBetween(expected, first) <= LATEST_START_DAYS &&
    daysBetween(last, today) <= OLDEST_LAST_DAY &&
    sorted.length >= (daysBetween(first, last) / DAYS_PER_YEAR) * LEAST_DAYS_PER_YEAR
  )
}

const hasHistory = (symbol: string): boolean => {
  const { allowedSources } = resolveInstrument(symbol)

  return allowedSources.includes('yahoo')
}

interface PriceHistoryResult {
  readonly written: number
  /** Symbols without a whole answer tonight. What was stored before stays. */
  readonly missing: readonly string[]
  /** Symbols left for the next night. */
  readonly waiting: number
}

type HistoryCms = Pick<CmsClient, 'listHeldSymbols' | 'listPriceHistories' | 'writePriceHistory'>

/**
 * Writes the daily prices of what members hold or held: symbols without any first, and then those
 * written longest ago. It stops when the source refuses more, and the rest waits a night.
 */
const writePriceHistories = async (
  cms: HistoryCms,
  now: Date,
  pauseMs = PAUSE_MS,
): Promise<PriceHistoryResult> => {
  const [held, stored] = await Promise.all([cms.listHeldSymbols(), cms.listPriceHistories()])
  const ids = new Map(stored.map(({ id, symbol }) => [symbol, id]))
  const followed = new Set(held.filter(hasHistory))
  const fresh = [...followed].filter((symbol) => !ids.has(symbol))
  const known = stored.map(({ symbol }) => symbol).filter((symbol) => followed.has(symbol))
  const kept = Math.min(known.length, STORED_PER_NIGHT)
  const tonight = [...fresh.slice(0, SYMBOLS_PER_NIGHT - kept), ...known].slice(
    0,
    SYMBOLS_PER_NIGHT,
  )
  const today = utcDay(now)
  const missing: string[] = []
  let written = 0
  let isBusy = false

  await mapLimited(tonight, CMS_WRITE_CONCURRENCY, async (symbol) => {
    if (isBusy) {
      return
    }

    const history = await fetchYahooHistory(symbol, INDEX_HISTORY_YEARS)

    if (history === 'busy') {
      isBusy = true

      return
    }

    await waitFor(pauseMs)

    if (history === null || !isWhole(history, today)) {
      missing.push(symbol)

      return
    }

    const { currency, payouts } = history
    const days: DaySeries = withoutNoise(history.days)

    try {
      await cms.writePriceHistory(ids.get(symbol), { symbol, currency, days, payouts })
      written += 1
    } catch (error) {
      // It is first in line again tomorrow, so it must not keep the others from their turn.
      log('error', 'a price history was not written', { symbol, error: describeError(error) })
      missing.push(symbol)
    }
  })

  if (tonight.length > 0 && written === 0) {
    throw new Error('no daily price history was read and written')
  }

  if (missing.length > 0) {
    log('warn', 'some symbols had no daily price history tonight', { missing })
  }

  if (isBusy) {
    log('warn', 'the source of daily prices refused more requests tonight', { written })
  }

  return { written, missing, waiting: followed.size - written - missing.length }
}

const refreshPriceHistories = (cms: Fetcher, apiKey: string): Promise<PriceHistoryResult> =>
  writePriceHistories(createCmsClient(cms, apiKey), new Date())

export { refreshPriceHistories, writePriceHistories }
