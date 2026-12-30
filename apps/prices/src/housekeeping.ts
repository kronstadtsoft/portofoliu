import { CMS_ORIGIN, describeError, parseJson } from '@portfolio/shared'
import { log } from './log'
import { refreshMarketHistory } from './marketHistory'
import { refreshPriceHistories } from './priceHistory'
import { requireSecret } from './secrets'

const CHORE_TIMEOUT_MS = 30_000

const ERROR_BODY_EXCERPT = 300

const OK = 200

const MULTI_STATUS = 207

interface Done {
  readonly status: number
  readonly result: unknown
}

interface Chore {
  readonly name: string
  readonly run: (cms: Fetcher, apiKey: string) => Promise<Done>
}

interface ChoreOutcome {
  readonly chore: string
  readonly status: number | null
  readonly result: unknown
}

/** A chore the CMS does itself, when it is asked. */
const asked =
  (path: string): Chore['run'] =>
  async (cms, apiKey) => {
    const response = await cms.fetch(`${CMS_ORIGIN}${path}`, {
      method: 'POST',
      headers: { authorization: `users API-Key ${apiKey}` },
      signal: AbortSignal.timeout(CHORE_TIMEOUT_MS),
    })
    const text = await response.text()

    if (!response.ok) {
      throw new Error(
        `POST ${path} answered ${response.status}: ${text.slice(0, ERROR_BODY_EXCERPT)}`,
      )
    }

    return { status: response.status, result: parseJson(text) }
  }

const CHORES: readonly Chore[] = [
  { name: 'erasure replay', run: asked('/api/erasure-ledger/replay') },
  { name: 'price fetch log prune', run: asked('/api/price-fetch-log/prune') },
  { name: 'market data thinning', run: asked('/api/market/thin') },
  { name: 'account retention', run: asked('/api/account-retention/purge') },
  { name: 'expired connections prune', run: asked('/api/api-keys/prune') },
  {
    name: 'market history',
    run: async (cms, apiKey) => ({ status: OK, result: await refreshMarketHistory(cms, apiKey) }),
  },
  {
    name: 'price history',
    run: async (cms, apiKey) => ({ status: OK, result: await refreshPriceHistories(cms, apiKey) }),
  },
]

const keepHouse = async (env: Env): Promise<readonly ChoreOutcome[]> => {
  const outcomes: ChoreOutcome[] = []

  for (const { name, run } of CHORES) {
    try {
      const { status, result } = await run(
        env.CMS,
        requireSecret(env.AGENT_API_KEY, 'AGENT_API_KEY'),
      )

      log(status === MULTI_STATUS ? 'error' : 'info', `${name} finished`, { result })
      outcomes.push({ chore: name, result, status })
    } catch (error) {
      const message = describeError(error)

      log('error', `${name} failed`, { error: message })
      outcomes.push({ chore: name, result: message, status: null })
    }
  }

  return outcomes
}

const isFailedChore = (outcome: ChoreOutcome): boolean =>
  outcome.status === null || outcome.status === MULTI_STATUS

export type { ChoreOutcome }
export { isFailedChore, keepHouse }
