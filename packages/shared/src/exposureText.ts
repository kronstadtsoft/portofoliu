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

/** Other names that funds print, in English and Romanian. */
const SECTOR_NAMES: Record<Sector, readonly string[]> = {
  technology: ['information technology', 'tech', 'it', 'tehnologie', 'tehnologia informatiei'],
  financials: ['financial services', 'financial', 'finance', 'financiar', 'servicii financiare'],
  'health-care': ['healthcare', 'health', 'sanatate'],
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
    'consum de baza',
  ],
  industrials: ['industrial', 'industrie'],
  communication: [
    'communication',
    'communications',
    'telecommunications',
    'telecommunication',
    'telecommunication services',
    'telecom',
    'comunicatii',
    'telecomunicatii',
    'servicii de comunicatii',
  ],
  energy: ['energie'],
  materials: ['basic materials', 'materiale', 'materiale de baza'],
  utilities: ['utility', 'utilitati'],
  'real-estate': ['property', 'imobiliare', 'imobiliar'],
}

const COUNTRY_NAMES: Readonly<Record<string, string>> = {
  usa: 'US',
  'u.s.': 'US',
  'united states of america': 'US',
  sua: 'US',
  uk: 'GB',
  'great britain': 'GB',
  anglia: 'GB',
  korea: 'KR',
  'republic of korea': 'KR',
  'korea, republic of': 'KR',
  'taiwan, province of china': 'TW',
  'hong kong': 'HK',
  'czech republic': 'CZ',
  cehia: 'CZ',
  turkey: 'TR',
  holland: 'NL',
  olanda: 'NL',
  'russian federation': 'RU',
}

/** What a fund calls the part it does not name. It stays unknown here too. */
const REST = new Set([
  'other',
  'others',
  'rest',
  'cash',
  'cash and other',
  'cash and/or derivatives',
  'unknown',
  'not classified',
  'alte',
  'altele',
  'alte tari',
  'restul',
  'numerar',
  'lichiditati',
])

const nameIn = (locale: string) => {
  const names = new Intl.DisplayNames([locale], { type: 'region' })
  return (code: string): string => names.of(code) ?? code
}

let english: ((code: string) => string) | null = null

export function exposureLabel(field: ExposureField, key: string): string {
  if (field === 'sectors') {
    return SECTORS[key as Sector] ?? key
  }
  english ??= nameIn('en')
  return english(key)
}

export const exposureKeysByLabel = (
  field: ExposureField,
): readonly { readonly key: string; readonly label: string }[] =>
  (field === 'sectors' ? SECTOR_KEYS : COUNTRY_CODES)
    .map((key) => ({ key, label: exposureLabel(field, key) }))
    .sort((one, other) => one.label.localeCompare(other.label))

const plain = (name: string): string =>
  folded(name).replaceAll('&', 'and').replace(/\s+/gu, ' ').trim()

const lookups = new Map<ExposureField, ReadonlyMap<string, string>>()

function lookupOf(field: ExposureField): ReadonlyMap<string, string> {
  const known = lookups.get(field)
  if (known !== undefined) {
    return known
  }
  const romanian = nameIn('ro')
  const names =
    field === 'sectors'
      ? SECTOR_KEYS.flatMap((key) =>
          [key, SECTORS[key], ...SECTOR_NAMES[key]].map((name) => [plain(name), key] as const),
        )
      : [
          ...COUNTRY_CODES.flatMap((code) =>
            [code, exposureLabel(field, code), romanian(code)].map(
              (name) => [plain(name), code] as const,
            ),
          ),
          ...Object.entries(COUNTRY_NAMES),
        ]
  const lookup = new Map(names)
  lookups.set(field, lookup)
  return lookup
}

export type ExposureReading =
  | { readonly ok: true; readonly shares: ExposureShares | null }
  | { readonly ok: false; readonly reason: 'name' | 'share' | 'repeated'; readonly line: string }
  | { readonly ok: false; readonly reason: 'sum'; readonly sum: number }

// "United States 62.1%", "Tehnologie; 25,3" or a copied row with a tab in it.
const LINE_SHAPE = /^(?<name>.*?\p{L}[^\d]*?)[\s:;|–-]*(?<share>\d[\d.,]*)\s*%?$/u

/**
 * Reads a list copied from the page of a fund, with a name and a percentage on each line. A name
 * alone stands for all of the holding, as for the share of one company.
 */
export function readExposureText(field: ExposureField, text: string): ExposureReading {
  const lines = text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line !== '')
  const lookup = lookupOf(field)
  const shares: Record<string, number> = {}
  for (const line of lines) {
    const { name = line, share } = LINE_SHAPE.exec(line)?.groups ?? {}
    const key = lookup.get(plain(name))
    if (key === undefined && !REST.has(plain(name))) {
      return { ok: false, reason: 'name', line }
    }
    const entry = share === undefined ? null : parseDecimal(share)
    const alone = entry === null && lines.length === 1
    const value = alone ? WHOLE : entry?.kind === 'number' ? entry.value : -1
    if (value < 0 || value > WHOLE) {
      return { ok: false, reason: 'share', line }
    }
    if (key !== undefined && value > 0) {
      if (shares[key] !== undefined) {
        return { ok: false, reason: 'repeated', line }
      }
      shares[key] = value
    }
  }
  return sharesFit(shares)
    ? { ok: true, shares: Object.keys(shares).length === 0 ? null : shares }
    : { ok: false, reason: 'sum', sum: sumOfShares(shares) }
}

/** The stored shares as the text a member edits, largest first. */
export const exposureText = (field: ExposureField, shares: ExposureShares | null): string =>
  Object.entries(shares ?? {})
    .sort(([, one], [, other]) => other - one)
    .map(([key, share]) => `${exposureLabel(field, key)} ${plainDecimal(share)}`)
    .join('\n')
