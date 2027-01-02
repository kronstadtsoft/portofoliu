import { factorsTo, holdingsNamed, receivedIncome } from '@portfolio/shared'
import { type ActivityFilter, activityWhere, NO_FILTER } from './activity-filter'
import type { CmsReader } from './cms-read.server'
import { dividendsToRecord } from './dividends.server'
import { todayIso } from './ledger-fields'
import { computePortfolio } from './portfolio.server'
import { ENTRIES_SHOWN, withDistinctNames } from './transactions'
import {
  incomeFilter,
  latestTransactions,
  listTransactions,
  readExpected,
} from './transactions.server'

/** The transactions and income of every holding, as the page and the phone show them. */
export async function readAllTransactions(
  cms: CmsReader,
  all: boolean,
  filter: ActivityFilter = NO_FILTER,
) {
  const where = activityWhere(filter)
  const [read, received, found] = await Promise.all([
    computePortfolio(cms),
    listTransactions(cms, incomeFilter),
    all || filter.query !== ''
      ? listTransactions(cms, where).then((entries) => ({ entries, count: entries.length }))
      : latestTransactions(cms, where),
  ])
  const portfolio = { ...read, holdings: withDistinctNames(read.holdings, read.accounts) }
  const ids = filter.query === '' ? null : holdingsNamed(filter.query, portfolio.holdings)
  const named = ids && found.entries.filter(({ holdingId }) => ids.has(holdingId))
  const { baseCurrency } = portfolio.breakdown
  const today = todayIso(portfolio.timeZone)
  const [dividends, expected] = await Promise.all([
    dividendsToRecord(cms, portfolio.holdings, portfolio, today),
    readExpected(cms, portfolio, received),
  ])
  return {
    entries: named === null ? found.entries : all ? named : named.slice(0, ENTRIES_SHOWN),
    count: named?.length ?? found.count,
    baseCurrency,
    dividends,
    names: portfolio.holdings.map(({ id, name }): readonly [number, string] => [id, name]),
    symbols: portfolio.holdings.flatMap(({ id, symbol }): readonly (readonly [number, string])[] =>
      symbol === null ? [] : [[id, symbol]],
    ),
    income: receivedIncome(received, factorsTo(portfolio.fxRates, baseCurrency), today),
    // The days are for the calendar, and there can be a hundred of them.
    expected: expected === null ? null : { ...expected, dividends: [] },
  }
}
