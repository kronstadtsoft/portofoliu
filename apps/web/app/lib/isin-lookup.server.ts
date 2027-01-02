import { withinRateLimit } from '@portfolio/shared'
import { findInstruments, type InstrumentMatch } from '@portfolio/shared/instruments'
import { type FindSymbols, type IsinLookup, MAX_ISINS_ASKED } from './isin-lookup'
import { log } from './log.server'
import { requireActiveUser } from './session.server'

// A worker holds six connections open at once, and the page may need one of its own.
const AT_ONCE = 5

/** Asks Yahoo for the listings of ISINs. The codes go there, and nothing else of the list does. */
export const symbolFinder =
  (
    env: Env,
    request: Request,
    /** The phone has checked who asks before this. */
    member?: { readonly id: string | number },
  ): FindSymbols =>
  async (isins) => {
    const { id: owner } = member ?? (await requireActiveUser(env, request))
    const listings = new Map<string, readonly InstrumentMatch[]>()
    const asked = isins.slice(0, MAX_ISINS_ASKED)
    const answer = (stopped: IsinLookup['stopped']): IsinLookup => ({
      listings,
      left: isins.length - listings.size,
      stopped,
    })
    for (let from = 0; from < asked.length; from += AT_ONCE) {
      const batch = asked.slice(from, from + AT_ONCE)
      const outcomes = await Promise.all(
        batch.map(async (isin) => {
          const allowed = await withinRateLimit({
            binding: 'SEARCH_LIMITER',
            key: `isins:${owner}`,
            limiter: env.SEARCH_LIMITER,
            log,
          })
          if (!allowed) {
            return 'busy'
          }
          const found = await findInstruments(isin, request.signal)
          if (!found.ok) {
            log('warn', 'the search for an ISIN failed', { detail: found.message })
            return 'unavailable'
          }
          listings.set(isin, found.matches)
          return null
        }),
      )
      const stopped = outcomes.find((outcome) => outcome !== null)
      if (stopped !== undefined) {
        return answer(stopped)
      }
    }
    return answer(null)
  }
