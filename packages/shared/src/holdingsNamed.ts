import { matchesSearch } from './textSearch'

/** The ids of the holdings that the words name, by their name or symbol. */
export const holdingsNamed = (
  query: string,
  holdings: readonly {
    readonly id: number
    readonly name: string
    readonly symbol: string | null
  }[],
): ReadonlySet<number> =>
  new Set(
    holdings
      .filter(({ name, symbol }) => matchesSearch(query, `${name} ${symbol ?? ''}`))
      .map(({ id }) => id),
  )
