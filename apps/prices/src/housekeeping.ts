import { CMS_ORIGIN, describeError, parseJson } from '@portfolio/shared'
import { log } from './log'
import { requireSecret } from './secrets'

const CHORE_TIMEOUT_MS = 30_000

const ERROR_BODY_EXCERPT = 300

const MULTI_STATUS = 207

interface Chore {
  readonly name: string
  readonly path: string
}

interface ChoreOutcome {
  readonly chore: string
  readonly status: number | null
  readonly result: unknown
}

const CHORES: readonly Chore[] = [
  { name: 'erasure replay', path: '/api/erasure-ledger/replay' },
  { name: 'price fetch log prune', path: '/api/price-fetch-log/prune' },
  { name: 'market data thinning', path: '/api/market/thin' },
  { name: 'account retention', path: '/api/account-retention/purge' },
  { name: 'expired connections prune', path: '/api/api-keys/prune' },
]

const runChore = async (cms: Fetcher, apiKey: string, chore: Chore): Promise<ChoreOutcome> => {
  const response = await cms.fetch(`${CMS_ORIGIN}${chore.path}`, {
    method: 'POST',
    headers: { authorization: `users API-Key ${apiKey}` },
    signal: AbortSignal.timeout(CHORE_TIMEOUT_MS),
  })
  const text = await response.text()

  if (!response.ok) {
    throw new Error(
      `POST ${chore.path} answered ${response.status}: ${text.slice(0, ERROR_BODY_EXCERPT)}`,
    )
  }

  const result = parseJson(text)

  log(response.status === MULTI_STATUS ? 'error' : 'info', `${chore.name} finished`, { result })

  return { chore: chore.name, result, status: response.status }
}

const keepHouse = async (env: Env): Promise<readonly ChoreOutcome[]> => {
  const outcomes: ChoreOutcome[] = []

  for (const chore of CHORES) {
    try {
      const apiKey = requireSecret(env.AGENT_API_KEY, 'AGENT_API_KEY')

      outcomes.push(await runChore(env.CMS, apiKey, chore))
    } catch (error) {
      const message = describeError(error)

      log('error', `${chore.name} failed`, { error: message })
      outcomes.push({ chore: chore.name, result: message, status: null })
    }
  }

  return outcomes
}

const isFailedChore = (outcome: ChoreOutcome): boolean =>
  outcome.status === null || outcome.status === MULTI_STATUS

export type { ChoreOutcome }
export { isFailedChore, keepHouse }
