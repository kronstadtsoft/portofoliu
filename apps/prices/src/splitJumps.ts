import { type NetWorthPrice, oldestOf } from '@portfolio/shared'
import type { AlertCursor } from './alertCursor'
import type { PriceDoc } from './cmsTypes'

// A split moves the quote by its ratio and is no event in the holding's value, so a symbol whose
// split falls after the figure an alert compares against is left out of this run's alerts.
const withoutSplitJumps = (
  fresh: ReadonlyMap<string, NetWorthPrice>,
  splits: ReadonlyMap<string, string>,
  closes: ReadonlyMap<string, PriceDoc>,
  previous: ReadonlyMap<string, PriceDoc>,
  cursors: ReadonlyMap<string, AlertCursor> = new Map(),
): ReadonlyMap<string, NetWorthPrice> =>
  new Map(
    [...fresh].filter(([symbol]) => {
      const splitAt = splits.get(symbol)
      const baseline = oldestOf([
        closes.get(symbol)?.fetchedAt ?? null,
        cursors.get(symbol)?.fetchedAt ?? null,
        previous.get(symbol)?.fetchedAt ?? null,
      ])

      return (
        splitAt === undefined || baseline === null || Date.parse(splitAt) <= Date.parse(baseline)
      )
    }),
  )

export { withoutSplitJumps }
