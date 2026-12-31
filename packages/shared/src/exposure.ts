import { asRecord } from './json'
import type { HoldingKind } from './types'

export const SECTORS = {
  technology: 'Technology',
  financials: 'Financials',
  'health-care': 'Health care',
  'consumer-cyclical': 'Consumer cyclical',
  'consumer-staples': 'Consumer staples',
  industrials: 'Industrials',
  communication: 'Communication services',
  energy: 'Energy',
  materials: 'Materials',
  utilities: 'Utilities',
  'real-estate': 'Real estate',
} as const

export type Sector = keyof typeof SECTORS

export const SECTOR_KEYS = Object.keys(SECTORS) as readonly Sector[]

/** Every ISO 3166-1 country, by its two letters. */
export const COUNTRY_CODES: readonly string[] =
  `AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS
  BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE
  EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM
  HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC
  LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA
  NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW
  SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO
  TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW`.split(/\s+/u)

export const EXPOSURE_FIELDS = ['sectors', 'countries'] as const

export type ExposureField = (typeof EXPOSURE_FIELDS)[number]

/** The entry of a form with the list that another holding of the same symbol lent to it. */
export const lentName = <F extends ExposureField>(field: F) => `lent-${field}` as const

/** Percent of a holding in each sector or country. What is missing from 100 is not known. */
export type ExposureShares = Readonly<Record<string, number>>

const EXPOSURE_KEYS: Record<ExposureField, ReadonlySet<string>> = {
  sectors: new Set(SECTOR_KEYS),
  countries: new Set(COUNTRY_CODES),
}

const WHOLE = 100

// The published shares of a fund are rounded, so many of them can add up to a little more.
const ROUNDING = 1

export const sumOfShares = (shares: ExposureShares): number =>
  Number(
    Object.values(shares)
      .reduce((sum, share) => sum + share, 0)
      .toFixed(2),
  )

export const sharesFit = (shares: ExposureShares): boolean =>
  sumOfShares(shares) <= WHOLE + ROUNDING

export const EXPOSURE_SHAPES: Record<ExposureField, string> = {
  sectors: `Use an object from sectors to percentages above 0 that add up to 100 at most. The sectors are ${SECTOR_KEYS.join(', ')}.`,
  countries:
    'Use an object from two-letter country codes to percentages above 0 that add up to 100 at most.',
}

export const isExposure = (field: ExposureField, value: unknown): value is ExposureShares => {
  const shares = asRecord(value)
  return (
    shares !== undefined &&
    Object.entries(shares).every(
      ([key, share]) =>
        EXPOSURE_KEYS[field].has(key) && typeof share === 'number' && share > 0 && share <= WHOLE,
    ) &&
    sharesFit(shares as ExposureShares)
  )
}

/** The stored shares, or null when the member has not written any. */
export const exposureOf = (field: ExposureField, value: unknown): ExposureShares | null =>
  isExposure(field, value) && Object.keys(value).length > 0 ? value : null

export const sameShares = (one: ExposureShares | null, other: ExposureShares | null): boolean => {
  const shares = Object.entries(one ?? {})
  return (
    shares.length === Object.keys(other ?? {}).length &&
    shares.every(([key, share]) => other?.[key] === share)
  )
}

/** The kinds that are businesses, or funds of them. A bond or a house has no sector to compare. */
const EXPOSED_KINDS: ReadonlySet<HoldingKind> = new Set<HoldingKind>(['stock', 'etf', 'fund'])

export const hasExposure = (kind: HoldingKind): boolean => EXPOSED_KINDS.has(kind)

export interface ExposedHolding {
  readonly id: number
  readonly name: string
  readonly kind: HoldingKind
  readonly symbol: string | null
  readonly sectors: ExposureShares | null
  readonly countries: ExposureShares | null
}

export interface ExposurePart {
  readonly key: string
  /** In the base currency. */
  readonly value: number
}

export interface ExposureSide {
  /** Largest first. */
  readonly parts: readonly ExposurePart[]
  readonly unknown: number
}

export interface ExposureSplit {
  /** Every stock and fund with a value, in the base currency. */
  readonly total: number
  readonly sectors: ExposureSide
  readonly countries: ExposureSide
  /** Holdings that lack either, largest first. */
  readonly missing: readonly {
    readonly id: number
    readonly name: string
    readonly value: number
    readonly lacks: readonly ExposureField[]
  }[]
  /** Counted holdings without a value today, so without a part in the totals. */
  readonly unvalued: number
}

export const symbolOf = ({ symbol }: ExposedHolding): string => (symbol ?? '').trim().toUpperCase()

/** The same share held in two accounts needs to be described once. */
export function sharesFor(
  field: ExposureField,
  holding: ExposedHolding,
  all: readonly ExposedHolding[],
): ExposureShares | null {
  const symbol = symbolOf(holding)
  return (
    holding[field] ??
    (symbol === ''
      ? null
      : (all.find((other) => symbolOf(other) === symbol && other[field] !== null)?.[field] ?? null))
  )
}

function sideOf(
  rows: readonly { readonly value: number; readonly shares: ExposureShares | null }[],
): ExposureSide {
  const totals = new Map<string, number>()
  let unknown = 0
  for (const { value, shares } of rows) {
    // Shares that a fund rounded up to a little over the whole may not count more than it holds.
    const whole = Math.max(WHOLE, sumOfShares(shares ?? {}))
    let left = value
    for (const [key, share] of Object.entries(shares ?? {})) {
      const part = (value * share) / whole
      totals.set(key, (totals.get(key) ?? 0) + part)
      left -= part
    }
    unknown += left
  }
  const total = rows.reduce((sum, { value }) => sum + value, 0)
  return {
    parts: [...totals]
      .map(([key, value]) => ({ key, value }))
      .sort((one, other) => other.value - one.value),
    // Not a trace that the arithmetic left behind.
    unknown: unknown > total * 1e-9 ? unknown : 0,
  }
}

/** What the member's stocks and funds are in, by sector and by country. */
export function exposureSplit(
  holdings: readonly ExposedHolding[],
  values: ReadonlyMap<number, number | null>,
): ExposureSplit {
  const counted = holdings.filter(({ id, kind }) => hasExposure(kind) && values.has(id))
  const rows = counted.flatMap((holding) => {
    const value = values.get(holding.id) ?? null
    return value === null || value <= 0
      ? []
      : [
          {
            id: holding.id,
            name: holding.name,
            value,
            sectors: sharesFor('sectors', holding, holdings),
            countries: sharesFor('countries', holding, holdings),
          },
        ]
  })
  return {
    total: rows.reduce((sum, { value }) => sum + value, 0),
    sectors: sideOf(rows.map(({ value, sectors }) => ({ value, shares: sectors }))),
    countries: sideOf(rows.map(({ value, countries }) => ({ value, shares: countries }))),
    missing: rows
      .flatMap(({ id, name, value, ...shares }) => {
        const lacks = EXPOSURE_FIELDS.filter((field) => shares[field] === null)
        return lacks.length === 0 ? [] : [{ id, name, value, lacks }]
      })
      .sort((one, other) => other.value - one.value),
    unvalued: counted.filter(({ id }) => (values.get(id) ?? null) === null).length,
  }
}

/** The same with a name on each part, from whoever knows the names. */
export function namedSplit(
  split: ExposureSplit,
  nameOf: (field: ExposureField, key: string) => string,
) {
  const named = (field: ExposureField) => ({
    ...split[field],
    parts: split[field].parts.map((part) => ({ ...part, label: nameOf(field, part.key) })),
  })
  return { ...split, sectors: named('sectors'), countries: named('countries') }
}
