import { roundTo } from './conversion'
import { type ExposedHolding, hasExposure, symbolOf } from './exposure'
import { asRecord } from './json'
import { folded } from './textSearch'

/** One company in a fund. */
export interface FundCompany {
  readonly name: string
  /** Percent of the fund. */
  readonly weight: number
  readonly isin?: string
  readonly ticker?: string
}

/** The largest companies of a fund, the heaviest first. */
export type FundContents = readonly FundCompany[]

/** Enough for nine tenths of a broad fund, and small enough to keep on the holding itself. */
export const MOST_COMPANIES = 250

const LONGEST_NAME = 80

const WEIGHT_DIGITS = 3

const WHOLE = 100

/** Weights that a fund rounded can add up to a little more than the whole. */
const ROUNDING = 1

const ISIN = /^[A-Z]{2}[A-Z\d]{9}\d$/u

const TICKER = /^[A-Z\d][A-Z\d./-]{0,11}$/u

export const FUND_CONTENTS_SHAPE = `Use a list of at most ${MOST_COMPANIES} companies, each with a name, a weight above 0 in percent, and if known an isin and a ticker. The weights add up to 100 at most.`

const fits = (value: unknown, shape: RegExp): boolean =>
  value === undefined || (typeof value === 'string' && shape.test(value))

const isCompany = (value: unknown): value is FundCompany => {
  const { name, weight, isin, ticker, ...rest } = asRecord(value) ?? {}
  return (
    typeof name === 'string' &&
    name.trim() !== '' &&
    name.length <= LONGEST_NAME &&
    typeof weight === 'number' &&
    weight > 0 &&
    weight <= WHOLE &&
    fits(isin, ISIN) &&
    fits(ticker, TICKER) &&
    Object.keys(rest).length === 0
  )
}

const weightOf = (companies: FundContents): number =>
  companies.reduce((sum, { weight }) => sum + weight, 0)

export const isFundContents = (value: unknown): value is FundContents =>
  Array.isArray(value) &&
  value.length <= MOST_COMPANIES &&
  value.every(isCompany) &&
  weightOf(value) <= WHOLE + ROUNDING

/** The stored list, or null when the member has not read a file of this fund. */
export const fundContentsOf = (value: unknown): FundContents | null =>
  isFundContents(value) && value.length > 0 ? value : null

const LEGAL_FORMS: ReadonlySet<string> = new Set(
  `inc incorporated corp corporation co company ltd limited plc sa ag nv se spa ab asa oyj as kgaa
  sab bhd tbk pjsc jsc pcl llc lp adr ads gdr ord ordinary npv reg registered shs shares share
  stock common cdi class cl series preferred pref prf`.split(/\s+/u),
)

const SHARE_CLASS = /^(?:class|cl|series)$/u

/**
 * The words of a name without its legal form and class of shares, since every fund house prints
 * those in its own way. Two classes of shares are the same company.
 */
function wordsOf(name: string): readonly string[] {
  const words = folded(name)
    .replace(/[.'’/]/gu, '')
    .split(/[^\p{L}\d]+/u)
    .filter((word) => word !== '')
  let end = words.length
  while (end > 1) {
    const last = words[end - 1] ?? ''
    if (LEGAL_FORMS.has(last)) {
      end -= 1
    } else if (end > 2 && last.length === 1 && SHARE_CLASS.test(words[end - 2] ?? '')) {
      end -= 2
    } else {
      break
    }
  }
  return words.slice(words[0] === 'the' && end > 1 ? 1 : 0, end)
}

const keyOf = (name: string): string => wordsOf(name).join('') || name.trim()

/** Tells which entries of several lists are the same company. */
function companyBook() {
  const byName = new Map<string, string>()
  const byIsin = new Map<string, string>()
  const byTicker = new Map<string, Map<string, string>>()
  const idOf = ({ name, isin, ticker }: Omit<FundCompany, 'weight'>): string => {
    const key = keyOf(name)
    const id = byName.get(key) ?? (isin === undefined ? undefined : byIsin.get(isin)) ?? key
    byName.set(key, id)
    if (isin !== undefined && !byIsin.has(isin)) {
      byIsin.set(isin, id)
    }
    if (ticker !== undefined) {
      const first = wordsOf(name)[0] ?? ''
      byTicker.set(ticker, (byTicker.get(ticker) ?? new Map<string, string>()).set(first, id))
    }
    return id
  }
  /** A ticker means another company on another exchange, so the first word must be the same too. */
  const ownedId = (name: string, symbol: string): string =>
    byName.get(keyOf(name)) ??
    byTicker.get(symbol.replace(/\.[A-Z]+$/u, ''))?.get(wordsOf(name)[0] ?? '') ??
    keyOf(name)
  return { idOf, ownedId }
}

/** The largest companies of a fund, each one once. */
export function largestCompanies(lines: FundContents): FundContents {
  const book = companyBook()
  const merged = new Map<string, FundCompany>()
  for (const line of [...lines].sort((one, other) => other.weight - one.weight)) {
    const id = book.idOf(line)
    const known = merged.get(id)
    merged.set(id, known === undefined ? line : { ...known, weight: known.weight + line.weight })
  }
  return [...merged.values()]
    .sort((one, other) => other.weight - one.weight)
    .slice(0, MOST_COMPANIES)
    .map(({ name, weight, isin, ticker }) => ({
      name: name.trim().slice(0, LONGEST_NAME).trim(),
      weight: Math.min(roundTo(weight, WEIGHT_DIGITS), WHOLE),
      ...(isin !== undefined && ISIN.test(isin) ? { isin } : {}),
      ...(ticker !== undefined && TICKER.test(ticker) ? { ticker } : {}),
    }))
    .filter(({ weight }) => weight > 0)
}

export interface OwnedCompany {
  readonly name: string
  /** In the base currency, through every fund and directly. */
  readonly value: number
  /** The part held as shares of its own. */
  readonly direct: number
  /** The holdings that it is in. */
  readonly holdingIds: readonly number[]
}

export interface FundOverlap {
  /** The two funds, by one holding of each. */
  readonly holdingIds: readonly [number, number]
  /** Percent of either fund that is the same as in the other one. */
  readonly share: number
  readonly companies: number
}

export interface LookThrough {
  /** Every stock and fund with a value, in the base currency. */
  readonly total: number
  /** Largest first. */
  readonly companies: readonly OwnedCompany[]
  /** Pairs with something in common, the most alike first. */
  readonly overlaps: readonly FundOverlap[]
  /** How many funds were compared. */
  readonly compared: number
  /** Funds without a list of what they own, largest first. */
  readonly unread: readonly { readonly id: number; readonly name: string; readonly value: number }[]
}

/** Beyond these the pairs are too many to read, and the funds too small to matter. */
const MOST_COMPARED = 20

function overlapOf(
  one: ReadonlyMap<string, number>,
  other: ReadonlyMap<string, number>,
): Pick<FundOverlap, 'share' | 'companies'> {
  let share = 0
  let companies = 0
  for (const [id, weight] of one) {
    const also = other.get(id)
    if (also !== undefined) {
      share += Math.min(weight, also)
      companies += 1
    }
  }
  return { share: Math.min(roundTo(share, 1), WHOLE), companies }
}

/** What the member owns of each company, and how much of one fund is in another. */
export function lookThrough(
  holdings: readonly ExposedHolding[],
  values: ReadonlyMap<number, number | null>,
  contents: ReadonlyMap<number, FundContents>,
): LookThrough {
  const rows = holdings
    .flatMap((holding) => {
      const value = values.get(holding.id) ?? 0
      return hasExposure(holding.kind) && value > 0 ? [{ ...holding, value }] : []
    })
    .sort((one, other) => other.value - one.value)
  const bySymbol = new Map<string, FundContents>()
  for (const holding of holdings) {
    const list = contents.get(holding.id)
    if (list !== undefined && symbolOf(holding) !== '' && !bySymbol.has(symbolOf(holding))) {
      bySymbol.set(symbolOf(holding), list)
    }
  }
  const book = companyBook()
  const funds = rows
    .filter(({ kind }) => kind !== 'stock')
    .map((fund) => ({ fund, list: contents.get(fund.id) ?? bySymbol.get(symbolOf(fund)) }))
  const owned = new Map<
    string,
    { name: string; value: number; direct: number; holdingIds: Set<number> }
  >()
  const add = (id: string, name: string, value: number, holding: number, isDirect: boolean) => {
    const known = owned.get(id) ?? { name, value: 0, direct: 0, holdingIds: new Set<number>() }
    known.value += value
    if (isDirect) {
      // The member's own name for it is the one they know.
      known.name = known.direct === 0 ? name : known.name
      known.direct += value
    }
    known.holdingIds.add(holding)
    owned.set(id, known)
  }
  const compared: { readonly id: number; readonly weights: ReadonlyMap<string, number> }[] = []
  const seen = new Set<string>()
  for (const { fund, list } of funds) {
    if (list === undefined) {
      continue
    }
    const weights = new Map<string, number>()
    for (const company of list) {
      const id = book.idOf(company)
      weights.set(id, (weights.get(id) ?? 0) + company.weight)
      add(id, company.name, (fund.value * company.weight) / WHOLE, fund.id, false)
    }
    // The same fund in two accounts is one fund.
    const symbol = symbolOf(fund)
    if (!seen.has(symbol) && compared.length < MOST_COMPARED) {
      compared.push({ id: fund.id, weights })
    }
    if (symbol !== '') {
      seen.add(symbol)
    }
  }
  for (const stock of rows.filter(({ kind }) => kind === 'stock')) {
    add(book.ownedId(stock.name, symbolOf(stock)), stock.name, stock.value, stock.id, true)
  }
  return {
    total: rows.reduce((sum, { value }) => sum + value, 0),
    companies: [...owned.values()]
      .map((company) => ({ ...company, holdingIds: [...company.holdingIds] }))
      .sort((one, other) => other.value - one.value),
    overlaps: compared
      .flatMap((one, at) =>
        compared.slice(at + 1).map((other) => ({
          holdingIds: [one.id, other.id] as const,
          ...overlapOf(one.weights, other.weights),
        })),
      )
      .filter(({ share }) => share > 0)
      .sort((one, other) => other.share - one.share),
    compared: compared.length,
    unread: funds.flatMap(({ fund, list }) =>
      list === undefined ? [{ id: fund.id, name: fund.name, value: fund.value }] : [],
    ),
  }
}
