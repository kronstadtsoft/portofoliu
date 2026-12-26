import {
  type LatestMarket,
  readUnrecordedDividends,
  type UnrecordedDividend,
} from '@portfolio/shared'
import type { HoldingDoc } from './cms-docs.server'
import type { CmsReader } from './cms-read.server'
import { listTransactions } from './transactions.server'

/** The dividends the member probably received and has not recorded. */
export const dividendsToRecord = (
  cms: CmsReader,
  holdings: readonly HoldingDoc[],
  market: Pick<LatestMarket, 'dividends' | 'splits'>,
  today: string,
): Promise<readonly UnrecordedDividend[]> =>
  readUnrecordedDividends((filter) => listTransactions(cms, filter), holdings, market, today)
