import { factorsTo, receivedIncome } from '@portfolio/shared'
import type { CmsReader } from './cms-read.server'
import { dividendsToRecord } from './dividends.server'
import { todayIso } from './ledger-fields'
import { computePortfolio } from './portfolio.server'
import { withDistinctNames } from './transactions'
import {
  incomeFilter,
  latestTransactions,
  listTransactions,
  readExpected,
} from './transactions.server'

/** The transactions and income of every holding, as the page and the phone show them. */
export async function readAllTransactions(cms: CmsReader, all: boolean) {
  const [read, received, latest] = await Promise.all([
    computePortfolio(cms),
    listTransactions(cms, incomeFilter),
    all
      ? listTransactions(cms).then((entries) => ({ entries, count: entries.length }))
      : latestTransactions(cms),
  ])
  const portfolio = { ...read, holdings: withDistinctNames(read.holdings, read.accounts) }
  const { baseCurrency } = portfolio.breakdown
  const today = todayIso(portfolio.timeZone)
  const [dividends, expected] = await Promise.all([
    dividendsToRecord(cms, portfolio.holdings, portfolio, today),
    readExpected(cms, portfolio, received),
  ])
  return {
    ...latest,
    baseCurrency,
    dividends,
    names: portfolio.holdings.map(({ id, name }): readonly [number, string] => [id, name]),
    income: receivedIncome(received, factorsTo(portfolio.fxRates, baseCurrency), today),
    // The days are for the calendar, and there can be a hundred of them.
    expected: expected === null ? null : { ...expected, dividends: [] },
  }
}
