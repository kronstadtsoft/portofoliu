import { isinIn } from '@portfolio/shared'
import { type InstrumentMatch, isSafeQuoteSymbol } from '@portfolio/shared/instruments'
import { phrase } from '../i18n/text'

/** The button of an import that asks which symbols the ISINs of the list have. */
export const FIND_SYMBOLS = 'find-symbols'

/** An ISIN that was asked before and did not lead to one symbol, and then the symbols it has. */
export const ISIN_ASKED = 'isinAsked'

export const FIND_HINT = phrase(
  '“Find symbols by ISIN” sends only the ISIN codes of these rows to Yahoo Finance and fills in the symbols it knows.',
)

/** Each one is a request to Yahoo, and the limit for a member is this many a minute. */
export const MAX_ISINS_ASKED = 20

export interface IsinLookup {
  /** The listings of each ISIN that got an answer. */
  readonly listings: ReadonlyMap<string, readonly InstrumentMatch[]>
  /** How many are left for another press. */
  readonly left: number
  /** `reread`: nothing was asked, because the rows came from other columns than the page showed. */
  readonly stopped: 'busy' | 'unavailable' | 'reread' | null
}

export type FindSymbols = (isins: readonly string[]) => Promise<IsinLookup>

/** The symbols of each ISIN that did not lead to one. The page carries them from step to step. */
export type AskedIsins = ReadonlyMap<string, readonly string[]>

interface Security {
  readonly isin: string | null
  readonly symbol: string
}

/** The ISINs to ask about: of securities without a symbol, each one once. */
export function isinsToFind(securities: readonly Security[], asked: AskedIsins): readonly string[] {
  return [
    ...new Set(
      securities.flatMap(({ isin, symbol }) =>
        isin === null || symbol !== '' || asked.has(isin) ? [] : [isin],
      ),
    ),
  ]
}

export const notAsked = (isins: readonly string[]): IsinLookup => ({
  listings: new Map(),
  left: isins.length,
  stopped: 'reread',
})

export const askedIn = (form: FormData): AskedIsins =>
  new Map(
    form.getAll(ISIN_ASKED).flatMap((value) => {
      const [isin = '', ...symbols] = String(value).split(' ')
      return isinIn(isin) === isin ? [[isin, symbols.filter(isSafeQuoteSymbol)] as const] : []
    }),
  )

export const askedValue = ([isin, symbols]: readonly [string, readonly string[]]): string =>
  [isin, ...symbols].join(' ')

/** The one listing of an ISIN. With several, only the member knows which one is held. */
export const onlyListing = (
  lookup: IsinLookup | null,
  isin: string | null,
): InstrumentMatch | null => {
  const [first, second] = lookup?.listings.get(isin ?? '') ?? []
  return first === undefined || second !== undefined ? null : first
}

/** What the next page has to leave out of its question. */
export const askedAfter = (form: FormData, lookup: IsinLookup | null): AskedIsins =>
  new Map([
    ...askedIn(form),
    ...[...(lookup?.listings ?? [])].flatMap(([isin, matches]) =>
      matches.length === 1 ? [] : [[isin, matches.map(({ symbol }) => symbol)] as const],
    ),
  ])
