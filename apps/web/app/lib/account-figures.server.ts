import { type AccountScope, groupTotals, inScope } from '@portfolio/shared'
import { noteIdsBySymbol } from './cms-docs.server'
import type { CmsReader } from './cms-read.server'
import { shapeHoldings } from './holdings-data'
import { computePortfolio } from './portfolio.server'
import { listTransactions, readReturnIn } from './transactions.server'

/**
 * What one account holds, is worth and returned, for its page and for the phone. Null when there is
 * no such account.
 */
export async function readAccountFigures(cms: CmsReader, scope: AccountScope) {
  const [portfolio, notes, entries] = await Promise.all([
    computePortfolio(cms),
    noteIdsBySymbol(cms),
    listTransactions(cms),
  ])
  const account = portfolio.accounts.find(({ id }) => id === scope) ?? null
  if (scope !== 'direct' && account === null) {
    return null
  }
  const holdings = portfolio.holdings.filter((holding) => inScope(holding, scope))
  const shaped = shapeHoldings({ ...portfolio, holdings }, 'category', notes)
  const groups = [...shaped.groups, ...shaped.archivedGroups]
  const { whole, leftOut } = await readReturnIn(cms, portfolio, entries, { scope })
  return {
    account,
    baseCurrency: shaped.baseCurrency,
    timeZone: portfolio.timeZone,
    worth: groupTotals(groups.flatMap(({ rows }) => rows)),
    owned: shaped.owned,
    gain: shaped.gain,
    whole,
    leftOut: leftOut.length,
    groups,
    closedGroups: shaped.closedGroups,
    closedCount: shaped.closedCount,
    showCost: shaped.showCost,
  }
}
