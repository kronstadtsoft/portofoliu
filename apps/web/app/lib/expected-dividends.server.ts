import {
  calendarDay,
  type EventType,
  type ExpectedDividend,
  type ExpectedIncome,
  MS_PER_DAY,
} from '@portfolio/shared'
import { asRelationId, asText } from './cms-json'
import { type CmsReader, readAllPages } from './cms-read.server'
import { dateInputValue } from './ledger-fields'
import { log } from './log.server'
import { computePortfolio } from './portfolio.server'
import { withDistinctNames } from './transactions'
import { readExpected } from './transactions.server'

export interface ExpectedDividends {
  readonly currency: ExpectedIncome['currency']
  readonly dividends: readonly ExpectedDividend[]
}

/** How far a company may move its day for an event to still be about the same dividend. */
const SAME_DIVIDEND_DAYS = 45

const YEAR_DAYS = 365

const EX_DIVIDEND: EventType = 'ex-dividend'

interface Announced {
  readonly holdingId: number
  readonly day: string
}

const distance = (left: string, right: string): number =>
  Math.abs((calendarDay(left) ?? 0) - (calendarDay(right) ?? 0)) / MS_PER_DAY

/**
 * Without the ones the member already has in the calendar. Each event stands for the nearest, unless
 * that is further than half the usual time between two: then it is about one that is late.
 */
export function withoutAnnounced(
  { dividends, holdings }: Pick<ExpectedIncome, 'dividends' | 'holdings'>,
  announced: readonly Announced[],
): readonly ExpectedDividend[] {
  const inYear = new Map(holdings.map(({ holdingId, payments }) => [holdingId, payments ?? 1]))
  return announced.reduce((left, { holdingId, day }) => {
    const reach = Math.min(SAME_DIVIDEND_DAYS, YEAR_DAYS / (inYear.get(holdingId) ?? 1) / 2)
    const [nearest] = left
      .filter((one) => one.holdingId === holdingId && distance(one.day, day) <= reach)
      .sort((one, other) => distance(one.day, day) - distance(other.day, day))
    return nearest === undefined ? left : left.filter((one) => one !== nearest)
  }, dividends)
}

/**
 * About when each holding goes ex-dividend in the year from `today`. Null when it could not be read,
 * since the calendar is worth showing without it.
 */
export async function readExpectedDividends(
  cms: CmsReader,
  today: string,
): Promise<ExpectedDividends | null> {
  try {
    const [portfolio, { docs }] = await Promise.all([
      computePortfolio(cms),
      // An event before today is about a dividend that the past ones count already.
      readAllPages(cms, '/api/events', {
        depth: '0',
        sort: 'date,id',
        'where[type][equals]': EX_DIVIDEND,
        'where[holding][exists]': 'true',
        'where[date][greater_than_equal]': `${today}T00:00:00.000Z`,
      }),
    ])
    const holdings = withDistinctNames(portfolio.holdings, portfolio.accounts)
    // Recorded income has no ex-dividend day, so it is not read.
    const expected = await readExpected(cms, { ...portfolio, holdings }, [])
    if (expected === null) {
      return null
    }
    const announced = docs.flatMap((doc) => {
      const about = asRelationId(doc['holding'])
      const day = dateInputValue(asText(doc['date']))
      const symbol = holdings.find(({ id }) => id === about)?.symbol ?? null
      // The day belongs to the share, whichever account holds it.
      return symbol === null || day === ''
        ? []
        : holdings.filter((row) => row.symbol === symbol).map(({ id }) => ({ holdingId: id, day }))
    })
    return { currency: expected.currency, dividends: withoutAnnounced(expected, announced) }
  } catch (error) {
    log('warn', 'expected dividends could not be read', { error: String(error) })
    return null
  }
}
