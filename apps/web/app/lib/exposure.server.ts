import {
  currencySplit,
  EXPOSURE_FIELDS,
  exposureSplit,
  hasExposure,
  type LabelLocale,
  lookThrough,
  sharesFor,
  shownCompanies,
} from '@portfolio/shared'
import { currentLanguage } from '../i18n/language'
import { listFundContents, listHoldings } from './cms-docs.server'
import type { CmsReader } from './cms-read.server'
import { exposureDraft, exposureOptions, isWhole } from './exposure'
import { computePortfolio } from './portfolio.server'
import { distinctNames } from './transactions'

/** What the member's stocks and funds are in, with the names that tell two holdings apart. */
export async function readExposure(cms: CmsReader) {
  const { breakdown, holdings, accounts } = await computePortfolio(cms)
  const names = distinctNames(holdings, accounts)
  const values = new Map(breakdown.holdings.map(({ holdingId, value }) => [holdingId, value]))
  const counted = new Set(holdings.filter(({ kind }) => hasExposure(kind)).map(({ id }) => id))
  return {
    currency: breakdown.baseCurrency,
    currencies: currencySplit(breakdown.holdings.filter(({ holdingId }) => counted.has(holdingId))),
    names,
    split: exposureSplit(
      holdings.map((holding) => ({ ...holding, name: names.get(holding.id) ?? holding.name })),
      values,
    ),
    holdings,
    values,
  }
}

/** The same, with the companies that the money is in through the funds. */
export async function readExposurePage(cms: CmsReader) {
  const [{ currency, currencies, names, split, holdings, values }, contents] = await Promise.all([
    readExposure(cms),
    listFundContents(cms),
  ])
  // By the names as written, since a company is known by them and not by the account they are in.
  const look = lookThrough(holdings, values, contents)
  return { currency, currencies, names, split, look: shownCompanies(look, names) }
}

/** What an editor of one holding's shares opens with, or null when it has none to write. */
export async function readHoldingExposure(
  cms: CmsReader,
  id: string,
  locale: LabelLocale = currentLanguage(),
) {
  const [holdings, contents] = await Promise.all([
    listHoldings(cms),
    listFundContents(cms, { 'where[id][equals]': id }),
  ])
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
    /** How many companies are kept from the file of the fund. */
    kept: contents.get(holding.id)?.length ?? 0,
    updatedAt: holding.updatedAt,
    written,
  }
}
