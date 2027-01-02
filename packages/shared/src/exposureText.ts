import { roundTo } from './conversion'
import { parseDecimal, plainDecimal } from './decimal'
import {
  COUNTRY_CODES,
  type ExposureField,
  type ExposureShares,
  SECTOR_KEYS,
  SECTORS,
  type Sector,
  sharesFit,
  sumOfShares,
} from './exposure'
import { folded } from './textSearch'

const WHOLE = 100
const SHARE_DIGITS = 6

export const addShares = (one: number | undefined, other: number): number =>
  roundTo((one ?? 0) + other, SHARE_DIGITS)

/** Other names that funds print, beside the labels of `SECTOR_LABELS`. */
const SECTOR_NAMES: Record<Sector, readonly string[]> = {
  technology: ['information technology', 'tech', 'it', 'tehnologia informatiei'],
  financials: ['financial services', 'financial', 'finance', 'financiar'],
  'health-care': ['healthcare', 'health', 'asistenta medicala'],
  'consumer-cyclical': [
    'consumer discretionary',
    'consumer cyclicals',
    'bunuri de consum ciclice',
    'consum discretionar',
  ],
  'consumer-staples': [
    'consumer defensive',
    'consumer non-cyclical',
    'consumer non-cyclicals',
    'bunuri de consum de baza',
  ],
  industrials: ['industrial'],
  communication: [
    'communication',
    'communications',
    'telecommunications',
    'telecommunication',
    'telecommunication services',
    'telecom',
    'comunicatii',
    'telecomunicatii',
    'servicii de comunicare',
    'servicii de telecomunicatii',
  ],
  energy: [],
  materials: ['basic materials', 'materiale de baza'],
  utilities: ['utility'],
  'real-estate': ['property', 'imobiliar', 'bunuri imobiliare'],
}

const COUNTRY_NAMES: Readonly<Record<string, string>> = {
  usa: 'US',
  'united states of america': 'US',
  sua: 'US',
  'statele unite': 'US',
  uk: 'GB',
  'great britain': 'GB',
  england: 'GB',
  anglia: 'GB',
  'marea britanie': 'GB',
  korea: 'KR',
  'korea (south)': 'KR',
  'republic of korea': 'KR',
  'korea, republic of': 'KR',
  'taiwan, province of china': 'TW',
  'hong kong': 'HK',
  'hong kong sar': 'HK',
  // Safari names the country this way.
  'china mainland': 'CN',
  macau: 'MO',
  macao: 'MO',
  uae: 'AE',
  'viet nam': 'VN',
  'slovak republic': 'SK',
  "cote d'ivoire": 'CI',
  'ivory coast': 'CI',
  'czech republic': 'CZ',
  cehia: 'CZ',
  turkey: 'TR',
  holland: 'NL',
  olanda: 'NL',
  'russian federation': 'RU',
}

/** What a fund calls the part it does not name. It stays unknown here too. */
const REST = new Set([
  'total',
  'other',
  'others',
  'other countries',
  'other sectors',
  'rest',
  'cash',
  'cash and other',
  'cash and/or derivatives',
  'cash and derivatives',
  'unknown',
  'not classified',
  'unclassified',
  'miscellaneous',
  'alte',
  'altele',
  'alte tari',
  'restul',
  'numerar',
  'lichiditati',
])

export const LABEL_LOCALES = ['en', 'ro'] as const

export type LabelLocale = (typeof LABEL_LOCALES)[number]

export const isLabelLocale = (value: unknown): value is LabelLocale =>
  LABEL_LOCALES.includes(value as LabelLocale)

export const SECTOR_LABELS: Record<LabelLocale, Readonly<Record<Sector, string>>> = {
  en: SECTORS,
  ro: {
    technology: 'Tehnologie',
    financials: 'Servicii financiare',
    'health-care': 'Sănătate',
    'consumer-cyclical': 'Consum ciclic',
    'consumer-staples': 'Consum de bază',
    industrials: 'Industrie',
    communication: 'Servicii de comunicații',
    energy: 'Energie',
    materials: 'Materiale',
    utilities: 'Utilități',
    'real-estate': 'Imobiliare',
  },
}

const regions = new Map<LabelLocale, Intl.DisplayNames>()

function countryLabel(code: string, locale: LabelLocale): string {
  const names = regions.get(locale) ?? new Intl.DisplayNames([locale], { type: 'region' })
  regions.set(locale, names)
  return names.of(code) ?? code
}

/** Countries need `Intl.DisplayNames`, which the engine of the phone app lacks. */
export const exposureLabel = (
  field: ExposureField,
  key: string,
  locale: LabelLocale = 'en',
): string =>
  field === 'sectors' ? (SECTOR_LABELS[locale][key as Sector] ?? key) : countryLabel(key, locale)

export const exposureKeysByLabel = (
  field: ExposureField,
  locale: LabelLocale = 'en',
): readonly { readonly key: string; readonly label: string }[] =>
  (field === 'sectors' ? SECTOR_KEYS : COUNTRY_CODES)
    .map((key) => ({ key, label: exposureLabel(field, key, locale) }))
    .sort((one, other) => one.label.localeCompare(other.label, locale))

/** What else a country is called: its two letters, and the names a member may search for. */
export const countryAliases = (code: string): readonly string[] => [
  code,
  ...Object.entries(COUNTRY_NAMES).flatMap(([name, named]) => (named === code ? [name] : [])),
]

const plain = (name: string): string =>
  folded(name)
    .replaceAll('&', 'and')
    .replaceAll('’', "'")
    .replaceAll('.', '')
    .replaceAll(',', ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/^the /u, '')

const lookups = new Map<ExposureField, ReadonlyMap<string, string>>()

function lookupOf(field: ExposureField): ReadonlyMap<string, string> {
  const known = lookups.get(field)
  if (known !== undefined) {
    return known
  }
  const names =
    field === 'sectors'
      ? SECTOR_KEYS.flatMap((key) =>
          [key, SECTORS[key], SECTOR_LABELS.ro[key], ...SECTOR_NAMES[key]].map(
            (name) => [plain(name), key] as const,
          ),
        )
      : [
          ...COUNTRY_CODES.flatMap((code) =>
            [code, exposureLabel(field, code), exposureLabel(field, code, 'ro')].map(
              (name) => [plain(name), code] as const,
            ),
          ),
          ...Object.entries(COUNTRY_NAMES).map(([name, code]) => [plain(name), code] as const),
        ]
  const lookup = new Map(names)
  lookups.set(field, lookup)
  return lookup
}

/** The sector or country a fund means by a name, or null when the app does not know it. */
export const exposureKeyOf = (field: ExposureField, name: string): string | null =>
  lookupOf(field).get(plain(name)) ?? null

export type ExposureReading =
  | { readonly ok: true; readonly shares: ExposureShares | null }
  | {
      readonly ok: false
      readonly reason: 'name' | 'share' | 'numbers' | 'repeated'
      readonly line: string
    }
  | { readonly ok: false; readonly reason: 'sum'; readonly sum: number }

const LETTER = /\p{L}/u
const DIGIT = /\d/u
const RANK = /^\d{1,3}[.)]\s/u
const MINUS = /[-−–]/u
/** What stands between a name and its number, or before a name as a bullet. */
const SEPARATORS = new Set(' \t\u00a0:;,|–—-−(•*')
const FIGURES = /[.,]?\d[\d.,]*/gu
/** "Japan,5,4" can be two columns or a decimal comma. */
const COMMA_COLUMNS = /^,\d+,\d/u
const PERCENT_NEXT = /^\s?%/u
const LONGEST_LINE = 200

/** The headings of the columns that a copied table brings along. */
const HEADINGS = new Set(
  `country countries sector sectors region market name weight weights weighting allocation fund
  benchmark index portfolio exposure of net assets in by tara tari sectoare pondere ponderea
  alocare fond`.split(/\s+/u),
)

const isHeading = (line: string): boolean =>
  !DIGIT.test(line) &&
  folded(line)
    .split(/[^\p{L}]+/u)
    .every((word) => word === '' || HEADINGS.has(word))

function trimmedName(text: string): string {
  let start = 0
  let end = text.length
  while (start < end && SEPARATORS.has(text.charAt(start))) {
    start += 1
  }
  while (end > start && SEPARATORS.has(text.charAt(end - 1))) {
    end -= 1
  }
  return text.slice(start, end)
}

/** One entry on each line, also where a copied table put the number under the name. */
function rowsOf(text: string): readonly string[] {
  const rows: string[] = []
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.trim()
    const before = rows.at(-1)
    if (LETTER.test(line)) {
      rows.push(line)
    } else if (DIGIT.test(line)) {
      if (before === undefined || DIGIT.test(before)) {
        rows.push(line)
      } else {
        rows[rows.length - 1] = `${before}\t${line}`
      }
    }
  }
  return rows
}

type Share = number | 'none' | 'numbers' | 'wrong'

function shareOf(figure: string): number | 'wrong' {
  // No share reaches 1,000, so a comma can only be the decimal mark.
  const entry = parseDecimal(figure, figure.includes(',') ? ',' : '.')
  return entry.kind === 'number' && entry.value <= WHOLE ? entry.value : 'wrong'
}

function shareIn(text: string): Share {
  if (LETTER.test(text)) {
    return 'wrong'
  }
  const figures = [...text.matchAll(FIGURES)]
  // A fund prints its own weight before the one of its index.
  const marked = figures.findIndex(({ 0: digits, index }) =>
    PERCENT_NEXT.test(text.slice(index + digits.length)),
  )
  // A number before it that could be a share too leaves a doubt about which one is meant.
  const doubted = figures.slice(0, marked === -1 ? figures.length - 1 : marked)
  if (doubted.some(([digits]) => marked === -1 || shareOf(digits) !== 'wrong')) {
    return 'numbers'
  }
  const figure = figures.at(marked)?.[0]
  return figure === undefined ? 'none' : shareOf(figure)
}

function rowIn(line: string): { readonly name: string; readonly share: Share } {
  const row = line.replace(RANK, '')
  const digit = row.search(DIGIT)
  // ".5" starts at its point, while the comma of "Japan,5" only stands between the two.
  const pointed = /^[\s(-][.,]$/u.test(row.slice(Math.max(0, digit - 2), Math.max(0, digit)))
  const at = digit === -1 ? row.length : digit - (pointed ? 1 : 0)
  if (COMMA_COLUMNS.test(row.slice(Math.max(0, at - 1)))) {
    return { name: trimmedName(row.slice(0, at)), share: 'numbers' }
  }
  // "Japan -0.05" is below zero, while the dash of "Japan - 5" only stands between the two.
  const negative = MINUS.test(row.charAt(at - 1)) && /[\s:;(]/u.test(row.charAt(at - 2))
  return { name: trimmedName(row.slice(0, at)), share: negative ? 'wrong' : shareIn(row.slice(at)) }
}

/**
 * Reads a list copied from the page of a fund, with a name and a percentage on each line. A name
 * alone stands for all of the holding, as for the share of one company.
 */
export function readExposureText(field: ExposureField, text: string): ExposureReading {
  const lookup = lookupOf(field)
  // "IN" is India before it is a word of a heading.
  const rows = rowsOf(text).filter((row) => lookup.has(plain(row)) || !isHeading(row))
  const shares: Record<string, number> = {}
  const seen = new Set<string>()
  for (const line of rows) {
    if (line.length > LONGEST_LINE) {
      return { ok: false, reason: 'name', line: `${line.slice(0, 60)}…` }
    }
    const { name: printed, share } = rowIn(line)
    const name = plain(printed)
    if (REST.has(name)) {
      continue
    }
    const key = lookup.get(name)
    if (key === undefined) {
      return { ok: false, reason: 'name', line }
    }
    if (seen.has(name)) {
      return { ok: false, reason: 'repeated', line }
    }
    seen.add(name)
    const value = share === 'none' && rows.length === 1 ? WHOLE : share
    if (typeof value !== 'number') {
      return { ok: false, reason: value === 'numbers' ? 'numbers' : 'share', line }
    }
    if (value > 0) {
      // Two names of one place are parts of it, as when a list splits a sector in two.
      shares[key] = addShares(shares[key], value)
    }
  }
  return sharesFit(shares)
    ? { ok: true, shares: Object.keys(shares).length === 0 ? null : shares }
    : { ok: false, reason: 'sum', sum: sumOfShares(shares) }
}

const shareText = (share: number, locale: LabelLocale): string =>
  locale === 'ro' ? plainDecimal(share).replace('.', ',') : plainDecimal(share)

/** The stored shares as the text a member edits, largest first. */
export const exposureText = (
  field: ExposureField,
  shares: ExposureShares | null,
  locale: LabelLocale = 'en',
): string =>
  Object.entries(shares ?? {})
    .sort(([, one], [, other]) => other - one)
    .map(([key, share]) => `${exposureLabel(field, key, locale)} ${shareText(share, locale)}`)
    .join('\n')
