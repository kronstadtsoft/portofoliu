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

/** The stored list, empty for a fund whose file names none, or null when no file was read. */
export const fundContentsOf = (value: unknown): FundContents | null =>
  isFundContents(value) ? value : null

/** Asks for the lists of the funds alone. Every other read of holdings leaves them out. */
export const FUND_CONTENTS_QUERY = {
  sort: 'id',
  'where[kind][in]': 'etf,fund',
  'where[contents][exists]': 'true',
  'select[contents]': 'true',
} as const

export const WITHOUT_FUND_CONTENTS = { 'select[contents]': 'false' } as const

export const fundContentsById = (
  docs: readonly Readonly<Record<string, unknown>>[],
): ReadonlyMap<number, FundContents> =>
  new Map(
    docs.flatMap(({ id, contents }) => {
      const list = fundContentsOf(contents)
      return typeof id === 'number' && list !== null ? [[id, list] as const] : []
    }),
  )

/** The largest lines of a fund. Two classes of shares stay two lines, each with its own codes. */
export function largestCompanies(lines: FundContents): FundContents {
  const merged = new Map<string, FundCompany>()
  for (const { name, weight, isin, ticker } of lines) {
    const line = {
      name: name.trim().slice(0, LONGEST_NAME).trim(),
      weight,
      ...(isin !== undefined && ISIN.test(isin) ? { isin } : {}),
      ...(ticker !== undefined && TICKER.test(ticker) ? { ticker } : {}),
    }
    const key = line.isin ?? `${line.name}|${line.ticker ?? ''}`
    const known = merged.get(key)
    merged.set(key, known === undefined ? line : { ...known, weight: known.weight + weight })
  }
  return [...merged.values()]
    .map((line) => ({ ...line, weight: Math.min(roundTo(line.weight, WEIGHT_DIGITS), WHOLE) }))
    .filter(({ weight }) => weight > 0)
    .sort((one, other) => other.weight - one.weight)
    .slice(0, MOST_COMPANIES)
}

const DEPOSITARY = /\b(?:adr|ads|gdr|depositary)\b/u

const LEGAL_FORMS: ReadonlySet<string> = new Set(
  `inc incorporated corp corporation co company ltd limited plc sa ag nv se spa ab asa oyj as kgaa
  sab bhd tbk pjsc jsc pcl llc lp adr ads gdr ord ordinary npv reg registered shs shares share
  stock common capital cdi class cl series preferred pref prf par`.split(/\s+/u),
)

const SHARE_CLASS = /^(?:class|cl|series)$/u

/** Letters that do not come apart into a plain one and its mark. */
const LETTERS: Readonly<Record<string, string>> = { ø: 'o', ł: 'l', đ: 'd', ß: 'ss', æ: 'ae' }

/**
 * The words of a name without its legal form and class of shares, since every fund house prints
 * those in its own way. Two classes of shares are the same company.
 */
function wordsOf(name: string): readonly string[] {
  const words = folded(name)
    .replace(/[øłđßæ]/gu, (letter) => LETTERS[letter] ?? letter)
    // As in `Home Depot Inc/The`.
    .replace(/\/the\b/u, ' ')
    .replace(/[.'’/]/gu, '')
    .split(/[^\p{L}\d]+/u)
    .filter((word) => word !== '' && word !== 'and')
  let end = words.length
  while (end > 1) {
    const last = words[end - 1] ?? ''
    const before = words[end - 2] ?? ''
    const isClass =
      last.length === 1 &&
      // `Atlas Copco AB-A`, and the registered shares of `Siemens N AG`.
      ((end > 2 && LEGAL_FORMS.has(before)) || (last === 'n' && end < words.length))
    if (isClass) {
      end -= SHARE_CLASS.test(before) ? 2 : 1
    } else if (LEGAL_FORMS.has(last)) {
      end -= 1
    } else {
      break
    }
  }
  return words.slice(words[0] === 'the' && end > 1 ? 1 : 0, end)
}

/** Two large companies share this name, and only the American one is ever `& Co`. */
const MERCK = 'merck'

const keyOf = (name: string): string => {
  const key = wordsOf(name).join('')
  return key === MERCK && /\b(?:co|inc)\b/u.test(folded(name))
    ? `${MERCK} us`
    : key || name.trim().toLowerCase()
}

const firstWord = (name: string): string => wordsOf(name)[0] ?? ''

const plainTicker = (ticker: string): string => ticker.replace(/[^A-Z\d]/gu, '')

/**
 * Tells which lines of several lists are the same company, whatever order the lists come in: by a
 * name, by an ISIN, or by both in turn. Equal names whose ISINs are of two countries are two
 * companies, such as a parent and its listed subsidiary, unless one of them is a depositary receipt.
 */
function companyBook(lines: readonly FundCompany[]) {
  const parents = new Map<string, string>()
  const rootOf = (node: string): string => {
    let root = node
    while (parents.has(root)) {
      root = parents.get(root) ?? root
    }
    return root
  }
  const join = (one: string, other: string) => {
    const [from, to] = [rootOf(one), rootOf(other)]
    if (from !== to) {
      parents.set(from, to)
    }
  }
  const countryOf = ({ name, isin }: FundCompany): string =>
    isin === undefined || DEPOSITARY.test(folded(name)) ? '' : isin.slice(0, 2)
  const countries = new Map<string, Map<string, number>>()
  for (const line of lines) {
    const country = countryOf(line)
    if (country !== '') {
      const key = keyOf(line.name)
      const known = countries.get(key) ?? new Map<string, number>()
      countries.set(key, known.set(country, (known.get(country) ?? 0) + line.weight))
    }
  }
  /** A name without a country goes with the largest company of that name. */
  const nodeOf = (name: string, country = ''): string => {
    const key = keyOf(name)
    const [largest] = [...(countries.get(key) ?? [])].sort(
      ([one, weight], [other, otherWeight]) => otherWeight - weight || one.localeCompare(other),
    )
    return `${key}|${country || (largest?.[0] ?? '')}`
  }
  const byTicker = new Map<string, string>()
  // The heaviest comes last, and so it has the ticker that two companies share.
  for (const line of [...lines].sort((one, other) => one.weight - other.weight)) {
    const node = nodeOf(line.name, countryOf(line))
    if (line.isin !== undefined) {
      join(line.isin, node)
    }
    if (line.ticker !== undefined) {
      byTicker.set(`${plainTicker(line.ticker)}|${firstWord(line.name)}`, node)
    }
  }
  return {
    idOf: (line: FundCompany): string => rootOf(nodeOf(line.name, countryOf(line))),
    /** A ticker is another company on another exchange, so the first word must be the same too. */
    ownedId: (name: string, symbol: string): string => {
      if (keyOf(name) === MERCK) {
        // Both have the ticker MRK, and only an American symbol has no exchange after it.
        return rootOf(nodeOf(/^[^.]+$/u.test(symbol) ? `${name} & Co` : name))
      }
      const ticker = plainTicker(symbol.replace(/\.[A-Z]+$/u, ''))
      return rootOf(byTicker.get(`${ticker}|${firstWord(name)}`) ?? nodeOf(name))
    },
  }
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
  /** Funds whose file was not read, largest first. */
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
  const funds = rows
    .filter(({ kind }) => kind !== 'stock')
    .map((fund) => ({ fund, list: contents.get(fund.id) ?? bySymbol.get(symbolOf(fund)) }))
  const book = companyBook(funds.flatMap(({ list }) => list ?? []))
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
    if (list === undefined || list.length === 0) {
      continue
    }
    const whole = Math.max(WHOLE, weightOf(list))
    const weights = new Map<string, number>()
    for (const company of list) {
      const id = book.idOf(company)
      weights.set(id, (weights.get(id) ?? 0) + company.weight)
      add(id, company.name, (fund.value * company.weight) / whole, fund.id, false)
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
  const idBySymbol = new Map<string, string>()
  for (const stock of rows.filter(({ kind }) => kind === 'stock')) {
    const symbol = symbolOf(stock)
    // One share in two accounts is one company, also when the member calls it two names.
    const id = idBySymbol.get(symbol) ?? book.ownedId(stock.name, symbol)
    if (symbol !== '') {
      idBySymbol.set(symbol, id)
    }
    add(id, stock.name, stock.value, stock.id, true)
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

const COMPANIES_SHOWN = 15

const OVERLAPS_SHOWN = 10

/** The top of each list, with the names that tell two holdings apart. */
export const shownCompanies = (look: LookThrough, names: ReadonlyMap<number, string>) => {
  const nameOf = (id: number): string => names.get(id) ?? ''
  return {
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
  }
}

export type ShownCompanies = ReturnType<typeof shownCompanies>
