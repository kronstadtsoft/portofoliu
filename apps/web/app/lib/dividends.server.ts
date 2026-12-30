import {
  type LatestMarket,
  readUnrecordedDividends,
  type UnrecordedDividend,
} from '@portfolio/shared'
import { phrase } from '../i18n/text'
import { getSettings, type HoldingDoc, readMarket, toHolding } from './cms-docs.server'
import { asRecord, asText } from './cms-json'
import type { CmsReader } from './cms-read.server'
import { dayToIso, todayIso } from './ledger-fields'
import { writeDoc } from './ledger-write.server'
import { log } from './log.server'
import type { FormFailure } from './payload-errors'
import type { Portfolio } from './portfolio.server'
import { listTransactions } from './transactions.server'

/** The dividends the member probably received and has not recorded. */
export const dividendsToRecord = (
  cms: CmsReader,
  holdings: readonly HoldingDoc[],
  market: Pick<LatestMarket, 'dividends' | 'splits'>,
  today: string,
): Promise<readonly UnrecordedDividend[]> =>
  readUnrecordedDividends((filter) => listTransactions(cms, filter), holdings, market, today)

/** The same for a page that is about more than dividends, which is worth showing without them. */
export const dividendsIfRead = (
  cms: CmsReader,
  portfolio: Pick<Portfolio, 'holdings' | 'dividends' | 'splits' | 'timeZone'>,
): Promise<readonly UnrecordedDividend[]> =>
  dividendsToRecord(cms, portfolio.holdings, portfolio, todayIso(portfolio.timeZone)).catch(
    (error: unknown) => {
      log('warn', 'dividends to record could not be read', { error: String(error) })
      return []
    },
  )

const NOT_LISTED = phrase('That dividend is no longer in the list. Nothing was changed.')

/** Stops suggesting one dividend, which must still be the one on the list. Null when it worked. */
export async function skipDividend(
  cms: CmsReader,
  id: string,
  day: string,
): Promise<FormFailure | null> {
  const path = `/api/holdings/${id}`
  const [doc, settings, market] = await Promise.all([
    cms.readMaybe(`${path}?depth=0`),
    getSettings(cms),
    readMarket(cms, 'mine', { rates: false }),
  ])
  const record = asRecord(doc)
  const holding = record === null ? null : toHolding(record)
  const listed =
    holding === null
      ? []
      : await dividendsToRecord(cms, [holding], market, todayIso(settings.timeZone))
  if (!listed.some((one) => one.day === day)) {
    return { code: 'dividend-not-listed', message: NOT_LISTED, fields: {} }
  }
  const saved = await writeDoc(
    cms,
    path,
    'PATCH',
    { dividendSkipped: dayToIso(day) },
    { editedFrom: asText(record?.['updatedAt']) ?? '' },
  )
  return saved.ok ? null : saved.failure
}
