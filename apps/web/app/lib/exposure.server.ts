import {
  EXPOSURE_FIELDS,
  exposureSplit,
  hasExposure,
  type LabelLocale,
  sharesFor,
} from '@portfolio/shared'
import { currentLanguage } from '../i18n/language'
import { listHoldings } from './cms-docs.server'
import type { CmsReader } from './cms-read.server'
import { exposureDraft, exposureOptions, isWhole } from './exposure'
import { computePortfolio } from './portfolio.server'
import { distinctNames } from './transactions'

/** What the member's stocks and funds are in, with the names that tell two holdings apart. */
export async function readExposure(cms: CmsReader) {
  const { breakdown, holdings, accounts } = await computePortfolio(cms)
  const names = distinctNames(holdings, accounts)
  const split = exposureSplit(
    holdings.map((holding) => ({ ...holding, name: names.get(holding.id) ?? holding.name })),
    new Map(breakdown.holdings.map(({ holdingId, value }) => [holdingId, value])),
  )
  return { currency: breakdown.baseCurrency, names, split }
}

/** What an editor of one holding's shares opens with, or null when it has none to write. */
export async function readHoldingExposure(
  cms: CmsReader,
  id: string,
  locale: LabelLocale = currentLanguage(),
) {
  const holdings = await listHoldings(cms)
  const holding = holdings.find((one) => String(one.id) === id && hasExposure(one.kind))
  if (holding === undefined) {
    return null
  }
  const written = EXPOSURE_FIELDS.map((field) => {
    // Shown as written for the same symbol elsewhere, since the totals already count it so.
    const shares = sharesFor(field, holding, holdings)
    const picks = holding.kind === 'stock' && isWhole(shares)
    return {
      field,
      text: exposureDraft(field, shares, picks, locale),
      borrowed: holding[field] === null && shares !== null,
      // Built here, since browsers name some countries differently from the server.
      options: picks ? exposureOptions(field, locale) : null,
    }
  })
  return {
    id: holding.id,
    name: holding.name,
    isStock: holding.kind === 'stock',
    updatedAt: holding.updatedAt,
    written,
  }
}
