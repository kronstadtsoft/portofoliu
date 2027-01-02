/** The button of an import that asks which symbols the ISINs of the list have. */
export const FIND_SYMBOLS = 'find-symbols'

/** An ISIN that was asked before and did not lead to one symbol, and then the symbols it has. */
export const ISIN_ASKED = 'isinAsked'

/** Why a search stopped early. `reread`: the rows came from other columns than were shown. */
export type SearchStop = 'busy' | 'unavailable' | 'reread' | null

/** What the search by ISIN can do for a list, and how far the last one came. */
export interface SymbolSearch {
  /** The fields `isinAsked` that the next step has to send again. */
  readonly asked: readonly string[]
  /** How many ISINs another search would ask about. */
  readonly toFind: number
  /** Null when this step did not search. */
  readonly last: {
    readonly found: number
    readonly left: number
    readonly stopped: SearchStop
  } | null
}

/** What is known of the symbol of one row. */
export interface ListingHint {
  /** The one listing that was just found and filled in. */
  readonly found: string | null
  /** The symbols to choose from, none when nothing was found. Null when that was not asked. */
  readonly several: readonly string[] | null
}
