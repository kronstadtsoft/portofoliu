import type { NetWorthPrice } from '@portfolio/shared'
import type { PriceDoc } from './cmsTypes'

// A split moves the quote by its ratio and is no event in the holding's value, so a symbol whose
// split falls after the figure an alert compares against is left out of this run's alerts.
const withoutSplitJumps = (
  fresh: ReadonlyMap<string, NetWorthPrice>,
  splits: ReadonlyMap<string, string>,
  closes: ReadonlyMap<string, PriceDoc>,
  previous: ReadonlyMap<string, PriceDoc>,
): ReadonlyMap<string, NetWorthPrice> =>
  new Map(
    [...fresh].filter(([symbol]) => {
      const splitAt = splits.get(symbol)
      const baseline = [closes.get(symbol)?.fetchedAt, previous.get(symbol)?.fetchedAt]
        .filter((at): at is string => at !== undefined)
        .sort((left, right) => left.localeCompare(right))[0]

      return splitAt === undefined || baseline === undefined || splitAt <= baseline
    }),
  )

export { withoutSplitJumps }
