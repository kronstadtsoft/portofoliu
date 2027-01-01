import { roundTo } from './conversion'
import { toCurrencyCode } from './currencies'
import { parseDecimal } from './decimal'
import type { ExposureField, ExposureShares } from './exposure'
import { sharesFit } from './exposure'
import { exposureKeyOf } from './exposureText'
import { type FundContents, isFundContents, largestCompanies } from './fundContents'
import { plain, readImportTable, unnamed } from './importTable'

/** The list of everything a fund owns, as its house publishes it for download. */
const FUND_COLUMNS = [
  'weight',
  'name',
  'sectors',
  'countries',
  'assetClass',
  'isin',
  'ticker',
] as const

type FundColumn = (typeof FUND_COLUMNS)[number]

type FundColumns = Partial<Record<FundColumn, number>>

// Without marks such as `(%)`. The surest come first, since a list can have several of one kind.
const HEADINGS: Readonly<Record<FundColumn, readonly string[]>> = {
  weight: [
    'weight',
    'weighting',
    'fund weight',
    'percent of fund',
    'of fund',
    'of funds',
    'of net assets',
    'of assets',
    'weight in',
    'portfolio weight',
    'percentage of fund',
    'percentage of net assets',
    'pondere',
    'ponderea',
    'pondere in activ',
    'pondere in activul net',
    'pondere in activ total',
    'pondere in activul total',
  ],
  name: [
    'name',
    'security name',
    'holding name',
    'issuer name',
    'constituent name',
    'holdings',
    'holding',
    'security',
    'company',
    'issuer',
    'instrument',
    'security description',
    'description',
    'nume',
    'denumire',
    'companie',
  ],
  sectors: [
    'sector',
    'gics sector',
    'icb sector',
    'sector name',
    'sector classification',
    'industry classification',
    'industry sector',
    'industry',
    'sectorul',
  ],
  countries: [
    'country',
    'location',
    'country of risk',
    'country name',
    'trade country name',
    'issue country',
    'country of incorporation',
    'tara',
    'region',
  ],
  assetClass: [
    'asset class',
    'asset type',
    'type of security',
    'security type',
    'asset category',
    'instrument type',
    'tip activ',
    'clasa de active',
    'tip instrument',
  ],
  isin: ['isin', 'isin code', 'security isin', 'cod isin'],
  ticker: ['ticker', 'issuer ticker', 'ticker symbol', 'trading symbol', 'symbol', 'simbol'],
}

// Without the percent sign these are amounts of money.
const WEIGHTS_IN_PERCENT = ['of nav', 'nav', 'net assets', 'market value', 'of market value']

const headingOf = (cell: string): string =>
  plain(cell)
    .replace(/[^\p{L}]+/gu, ' ')
    .trim()

const columnsIn = (headers: readonly string[]): FundColumns => {
  const names = headers.map(headingOf)
  return Object.fromEntries(
    FUND_COLUMNS.flatMap((column) => {
      const known = HEADINGS[column].find((heading) => names.includes(heading))
      const at =
        known === undefined && column === 'weight'
          ? headers.findIndex(
              (header, index) =>
                header.includes('%') && WEIGHTS_IN_PERCENT.includes(names[index] ?? ''),
            )
          : names.indexOf(known ?? '\0')
      return at === -1 ? [] : [[column, at]]
    }),
  )
}

const isFundList = ({ weight, sectors, countries }: FundColumns): boolean =>
  weight !== undefined && (sectors !== undefined || countries !== undefined)

const MANY_ROWS = 100_000

/**
 * How many of the columns the start of a list has, or nothing for a list of another kind. Of two
 * alike the longer one is more, since a sheet with the ten largest often comes before the full one.
 */
export const fitsFundFile = (text: string): number => {
  const { headers, rows } = readImportTable(text, columnsIn)
  const columns = columnsIn(headers)
  return isFundList(columns)
    ? Object.keys(columns).length + Math.min(rows.length / MANY_ROWS, 0.9)
    : 0
}

/** What a fund holds beside its companies. Its place says where a bank is, and no business. */
const NOT_A_COMPANY =
  /\b(?:cash|money market|fx|forwards?|futures?|derivatives?|swaps?|options?|currency|currencies|collateral|liquidity|repos?|(?:time |term )?deposits?|short.term investments?|numerar|depozite?|lichiditati|disponibilitati|conturi curente|instrumente derivate)\b/u

/** A fund in a fund. Its country is where it is registered, not where its money is. */
const A_FUND = /\b(?:etfs?|funds?|fonduri?|fond|ucits)\b/u

const MONEY =
  /^(?:(?:us|u\.s\.|american|canadian|australian|hong kong|singapore|new zealand|taiwan|new taiwan|british|japanese|swiss|swedish|norwegian|danish|korean|south korean|indian|chinese|offshore|polish|romanian|hungarian|czech|brazilian|south african|mexican|malaysian|thai|israeli|turkish|saudi|uae|indonesian|philippine|chilean) )?(?:dollars?|euros?|pounds?|pound sterling|yen|francs?|kron[ae]|won|rupees?|yuan|renminbi|zloty|leu|lei|forint|koruna|reals?|rand|pesos?|ringgit|baht|shekels?|lira|riyals?|dirhams?|rupiah)(?: currency)?$/u

/** The same by name alone, for a list without asset classes. Forward Air is a company. */
const NAMED_CASH =
  /^(?:other ?\/ ?)?(?:\p{L}{3} )?cash(?: \p{L}{3}| at bank)?$|^cash (?:and|&|collateral)\b|\bforward$|\bfut\b|^\p{L}{3} ?\/ ?\p{L}{3}\b/u

const isMoney = (name: string): boolean =>
  NAMED_CASH.test(name) || MONEY.test(name) || toCurrencyCode(name.toUpperCase()) !== undefined

/** In the classes of bonds this one has the makers of medicines too. */
const TWO_SECTORS = /^consumer,? non.?cyclicals?$/u

/** In those classes every company that is no bank and no utility. */
const ANY_INDUSTRY = /^industrials?$/u

const OF_BONDS =
  /\bfixed income\b|\bbonds?\b|\bobligat|\btreasur|\bsovereign\b|^banking$|^utility$/u

// Total was the name of an oil company for long.
const TOTAL = /^(?:grand |sub)?totals?(?: (?:net )?(?:assets|fund|portfolio|weight))?$|^suma?$/u

// Also what would be the code of Namibia.
const NOTHING = /^(?:n\/?a|n\.a\.?|[^\p{L}]*)$/iu

/** A weight, or null for a cell without one. A minus is a loan or a hedge, and owns nothing. */
const weightIn = (cell: string): number | null => {
  const figure = cell.replace(/^=/u, '').replaceAll('%', '').trim()
  if (/^\d(?:\.\d+)?e[-+]?\d+$/iu.test(figure)) {
    return Number(figure)
  }
  // No weight reaches 1,000, so a comma can only be the decimal mark.
  const entry = parseDecimal(figure, figure.includes(',') ? ',' : '.')
  return entry.kind === 'number' && entry.value > 0 ? entry.value : null
}

/** A cell that says there is no weight worth a figure. */
const NO_WEIGHT = /^(?:[^\p{L}\d]*|n\/?a|n\.a\.?|[<=]*-?[−\d.,\s]+(?:e[-+]?\d+)?%?)$/iu

export interface FundSummary {
  readonly ok: true
  /** How many companies or bonds have a weight. */
  readonly count: number
  /** Percent of the fund that they are together. */
  readonly share: number
  /** Null when the list names none that the app knows. */
  readonly sectors: ExposureShares | null
  readonly countries: ExposureShares | null
  /** Null for a list without names, and for a fund of bonds, whose names are of single loans. */
  readonly contents: FundContents | null
  /** Names of sectors and countries that the app does not know, the heaviest first. */
  readonly unknown: readonly string[]
}

export type FundReading =
  | FundSummary
  | { readonly ok: false; readonly reason: 'headings' | 'rows' | 'weights' | 'lines' | 'names' }

const WHOLE = 100

const DIGITS = 2

/** The largest sum that a list of fractions of one can have, with what rounding adds. */
const MOST_AS_FRACTIONS = 1.5

/** Ten holdings of the broadest fund are more than this, so a smaller sum is another unit. */
const LEAST_PERCENT = 5

interface Line {
  readonly weight: number
  readonly name: string
  readonly isin: string
  readonly ticker: string
  readonly isFund: boolean
  readonly isWritten: boolean
  readonly sectors: string
  readonly countries: string
  readonly isCompany: boolean
  readonly isBond: boolean
}

const weightOf = (lines: readonly Line[]): number =>
  lines.reduce((sum, { weight }) => sum + weight, 0)

/**
 * What to multiply the weights by to have percents, or null when that is not certain. Every line
 * counts, also one that names no sector: a fund can put most of its money in another fund.
 */
function scaleOf(all: readonly Line[], heading: string): number | null {
  const lines = all.filter(({ isCompany }) => isCompany)
  if (lines.some(({ isWritten }) => isWritten)) {
    return 1
  }
  const saysPercent = heading.includes('%') || /\bpercent/u.test(plain(heading))
  // Both legs of a hedge add up to more than the fund, but each one alone does not.
  if (
    weightOf(lines) <= MOST_AS_FRACTIONS &&
    all.every(({ weight }) => weight <= MOST_AS_FRACTIONS)
  ) {
    return saysPercent ? null : WHOLE
  }
  return saysPercent || weightOf(all) >= LEAST_PERCENT ? 1 : null
}

/** Weights that a fund rounded can bring one country a little over the whole, which no share is. */
const withinWhole = (shares: ExposureShares | null): ExposureShares | null =>
  shares === null
    ? null
    : Object.fromEntries(
        Object.entries(shares).map(([key, share]) => [key, Math.min(share, WHOLE)] as const),
      )

/** Adds up the sectors and countries of everything a fund owns. */
export function readFundFile(text: string): FundReading {
  const { headers, rows } = readImportTable(text, columnsIn)
  const columns = columnsIn(headers)
  if (!isFundList(columns)) {
    return { ok: false, reason: 'headings' }
  }
  if (rows.every((row) => row.every((one) => one.trim() === ''))) {
    return { ok: false, reason: 'rows' }
  }
  const cell = (row: readonly string[], column: FundColumn): string => {
    const written = row[columns[column] ?? -1]?.trim() ?? ''
    return NOTHING.test(written) && column !== 'weight' ? '' : written
  }
  const width = headers.reduce((last, heading, at) => (heading === unnamed(at) ? last : at + 1), 0)
  let wider = 0
  let unread = 0
  const lines = rows.flatMap((row): readonly Line[] => {
    const written = cell(row, 'weight')
    const weight = weightIn(written)
    const name = plain(cell(row, 'name'))
    // The sum under a list stands without a name, or says what it is.
    const isTotal =
      columns.name === undefined ? row.some((one) => TOTAL.test(plain(one))) : TOTAL.test(name)
    if (isTotal || (columns.name !== undefined && name === '')) {
      return []
    }
    const [sectors, countries] = [cell(row, 'sectors'), cell(row, 'countries')]
    wider += row.slice(width).some((rest) => rest !== '') ? 1 : 0
    if (weight === null) {
      const isHeading = written === headers[columns.weight ?? -1]
      const isUnread = !(NO_WEIGHT.test(written) || isHeading) && sectors + countries !== ''
      unread += isUnread ? 1 : 0
      return []
    }
    const assetClass = cell(row, 'assetClass')
    const kind = plain(`${assetClass} | ${sectors}`.replaceAll('_', ' '))
    const isFund = A_FUND.test(plain(assetClass))
    return [
      {
        weight,
        name: cell(row, 'name'),
        isin: cell(row, 'isin').toUpperCase(),
        ticker: cell(row, 'ticker').toUpperCase(),
        isFund,
        isWritten: written.includes('%'),
        // By its class, which no sector or country goes by, so that the member reads about it.
        sectors: isFund ? assetClass : sectors,
        countries: isFund ? assetClass : countries,
        isBond: OF_BONDS.test(plain(assetClass)) || OF_BONDS.test(plain(sectors)),
        isCompany: !(NOT_A_COMPANY.test(kind) || (assetClass === '' && isMoney(name))),
      },
    ]
  })
  if (unread > 0) {
    return { ok: false, reason: 'lines' }
  }
  const owned = lines.filter(({ isCompany }) => isCompany)
  const scale = scaleOf(lines, headers[columns.weight ?? -1] ?? '')
  // A decimal comma in a list with commas between its columns makes most rows too wide.
  if (owned.length === 0 || scale === null || wider * 2 > lines.length) {
    return { ok: false, reason: 'weights' }
  }
  const isBonds = weightOf(owned.filter(({ isBond }) => isBond)) * 2 > weightOf(owned)
  const unknown = new Map<string, number>()
  const sharesOf = (field: ExposureField): ExposureShares | null => {
    const totals = new Map<string, number>()
    for (const { [field]: name, weight } of owned) {
      const isUnclear =
        field === 'sectors' &&
        (TWO_SECTORS.test(plain(name)) || (isBonds && ANY_INDUSTRY.test(plain(name))))
      const key = isUnclear ? null : exposureKeyOf(field, name)
      if (key !== null) {
        totals.set(key, (totals.get(key) ?? 0) + weight * scale)
      } else if (name !== '') {
        unknown.set(name, (unknown.get(name) ?? 0) + weight)
      }
    }
    const shares = [...totals]
      .map(([key, share]) => [key, roundTo(share, DIGITS)] as const)
      .filter(([, share]) => share > 0)
    return shares.length === 0 ? null : Object.fromEntries(shares)
  }
  const sectors = sharesOf('sectors')
  const countries = sharesOf('countries')
  const companies =
    isBonds || columns.name === undefined
      ? []
      : largestCompanies(
          owned
            .filter(({ isFund }) => !isFund)
            .map(({ name, weight, isin, ticker }) => ({
              name,
              weight: weight * scale,
              ...(isin === '' ? {} : { isin }),
              ...(ticker === '' ? {} : { ticker }),
            })),
        )
  const contents = companies.length === 0 ? null : companies
  if (sectors === null && countries === null && contents === null) {
    return { ok: false, reason: 'names' }
  }
  if (
    ![sectors, countries].every((shares) => sharesFit(shares ?? {})) ||
    !isFundContents(companies)
  ) {
    return { ok: false, reason: 'weights' }
  }
  const described = owned.filter(
    ({ sectors: sector, countries: country, isFund }) =>
      sector !== '' || country !== '' || (sectors === null && countries === null && !isFund),
  )
  return {
    ok: true,
    count: described.length,
    share: Math.min(roundTo(weightOf(described) * scale, 1), WHOLE),
    sectors: withinWhole(sectors),
    countries: withinWhole(countries),
    contents,
    unknown: [...unknown].sort(([, one], [, other]) => other - one).map(([name]) => name),
  }
}
