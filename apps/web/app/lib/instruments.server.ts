import { withinRateLimit } from '@portfolio/shared'
import { findInstruments, type InstrumentMatch, readSearch } from '@portfolio/shared/instruments'
import { phrase } from '../i18n/text'
import { log } from './log.server'

const OK = 200

const BAD_REQUEST = 400

const TOO_MANY_REQUESTS = 429

const BAD_GATEWAY = 502

/** The website says these in the language of the page, and the phone by their `code`. */
const REFUSALS = {
  'too-short': { status: BAD_REQUEST, error: phrase('Type at least two characters.') },
  'too-long': {
    status: BAD_REQUEST,
    error: phrase('Search with 60 characters or fewer.'),
  },
  'bad-isin': {
    status: BAD_REQUEST,
    error: phrase('That ISIN has a typing mistake: its last digit does not match the rest.'),
  },
  busy: {
    status: TOO_MANY_REQUESTS,
    error: phrase('Too many searches. Wait a minute and try again.'),
  },
  unavailable: {
    status: BAD_GATEWAY,
    error: phrase('The search did not answer. Try again, or type the symbol yourself.'),
  },
} as const

interface InstrumentAnswer {
  readonly status: number
  readonly body:
    | { readonly matches: readonly InstrumentMatch[] }
    | { readonly code: string; readonly error: string }
}

function refused(reason: keyof typeof REFUSALS): InstrumentAnswer {
  const { status, error } = REFUSALS[reason]
  return { status, body: { code: `search-${reason}`, error } }
}

export async function searchInstruments(
  env: Env,
  owner: number,
  typed: string,
  signal: AbortSignal,
): Promise<InstrumentAnswer> {
  const search = readSearch(typed)
  if ('refusal' in search) {
    return refused(search.refusal)
  }
  const allowed = await withinRateLimit({
    binding: 'SEARCH_LIMITER',
    key: `search:${owner}`,
    limiter: env.SEARCH_LIMITER,
    log,
  })
  if (!allowed) {
    return refused('busy')
  }
  const found = await findInstruments(search.query, signal)
  if (found.ok) {
    return { status: OK, body: { matches: found.matches } }
  }
  // Without the query, which a member typed.
  log('warn', 'the instrument search failed', { detail: found.message })
  return refused('unavailable')
}
