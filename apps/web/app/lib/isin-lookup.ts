import type { InstrumentMatch } from '@portfolio/shared/instruments'
import { phrase } from '../i18n/text'

/** The button of an import that asks which symbols the ISINs of the list have. */
export const FIND_SYMBOLS = 'find-symbols'

/** The ISINs that were asked before and did not lead to one symbol. */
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

interface Security {
  readonly isin: string | null
  readonly symbol: string
}

/** The ISINs to ask about: of securities without a symbol, each one once. */
export function isinsToFind(
  securities: readonly Security[],
  asked: readonly string[],
): readonly string[] {
  const known = new Set(asked)
  return [
    ...new Set(
      securities.flatMap(({ isin, symbol }) =>
        isin === null || symbol !== '' || known.has(isin) ? [] : [isin],
      ),
    ),
  ]
}

export const notAsked = (isins: readonly string[]): IsinLookup => ({
  listings: new Map(),
  left: isins.length,
  stopped: 'reread',
})

export const askedIn = (form: FormData): readonly string[] => form.getAll(ISIN_ASKED).map(String)

/** The one listing of an ISIN. With several, only the member knows which one is held. */
export const onlyListing = (
  lookup: IsinLookup | null,
  isin: string | null,
): InstrumentMatch | null => {
  const [first, second] = lookup?.listings.get(isin ?? '') ?? []
  return first === undefined || second !== undefined ? null : first
}

/** What the next page has to leave out of its question. */
export const askedAfter = (form: FormData, lookup: IsinLookup | null): readonly string[] => [
  ...new Set([
    ...askedIn(form),
    ...[...(lookup?.listings.keys() ?? [])].filter((isin) => onlyListing(lookup, isin) === null),
  ]),
]
