import {
  EXPOSURE_FIELDS,
  exposureSplit,
  hasExposure,
  type LabelLocale,
  lookThrough,
  sharesFor,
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
  return {
    currency: breakdown.baseCurrency,
    names,
    split: exposureSplit(
      holdings.map((holding) => ({ ...holding, name: names.get(holding.id) ?? holding.name })),
      values,
    ),
    holdings,
    values,
  }
}

const COMPANIES_SHOWN = 15

const OVERLAPS_SHOWN = 10

/** The same, with the companies that the money is in through the funds. */
export async function readExposurePage(cms: CmsReader) {
  const [{ currency, names, split, holdings, values }, contents] = await Promise.all([
    readExposure(cms),
    listFundContents(cms),
  ])
  // By the names as written, since a company is known by them and not by the account they are in.
  const look = lookThrough(holdings, values, contents)
  const nameOf = (id: number): string => names.get(id) ?? ''
  return {
    currency,
    names,
    split,
    look: {
      hasFunds: look.compared + look.unread.length > 0,
      compared: look.compared,
      unread: look.unread.map(({ id }) => ({ id, name: nameOf(id) })),
      companies: look.companies.slice(0, COMPANIES_SHOWN).map((company) => ({
        name: company.name,
        value: company.value,
        direct: company.direct,
        within: company.holdingIds.map(nameOf),
      })),
      overlaps: look.overlaps
        .slice(0, OVERLAPS_SHOWN)
        .map(({ holdingIds: [one, other], ...rest }) => ({
          ...rest,
          one: nameOf(one),
          other: nameOf(other),
        })),
    },
  }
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
