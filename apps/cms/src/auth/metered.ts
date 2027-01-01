import { getCloudflareContext } from '@opennextjs/cloudflare'
import config from '@payload-config'
import {
  type ApiPlan,
  bearerApiKey,
  DEFAULT_API_PLAN,
  isApiPlan,
  secondsUntilNextUtcDay,
  usageDayOf,
  withinRateLimit,
  workerLog,
} from '@portfolio/shared'
import { getPayload, type Payload } from 'payload'
import type { User } from '../payload-types'
import {
  type Budget,
  budgetOf,
  budgetRefusal,
  burstRefusal,
  limiterNameOf,
  meterHeaders,
  overBudget,
  recordOperation,
  usedToday,
} from './meter'
import { lookUpKey, type ResolvedKey, withResolvedKey } from './personalApiKey'

interface SlugArgs {
  readonly params: Promise<{ slug?: string[] }>
}

type RestHandler = (request: Request, args: SlugArgs) => Promise<Response>

interface Metered {
  readonly day: string
  readonly headers: Record<string, string>
  readonly hit: ResolvedKey
  readonly payload: Payload
  readonly refusal: Response | null
}

const TOO_MANY_REQUESTS = 429

const UNAUTHORIZED = 401

// Apart from the 403 of an ordinary refusal, so a client holding a removed key knows to reconnect
// rather than to stop asking for that one thing.
const unknownKey = (): Response =>
  Response.json(
    { errors: [{ message: 'This API key does not exist, or it has been removed.' }] },
    { headers: { 'WWW-Authenticate': 'Bearer error="invalid_token"' }, status: UNAUTHORIZED },
  )

const BURST_WINDOW_SECONDS = 60

// Uncast, so a limiter renamed in wrangler.jsonc fails `pnpm typecheck` rather than failing
// open forever. The generated env is the only list of binding names.
const limiters = (): Partial<CloudflareEnv> => {
  try {
    return getCloudflareContext().env
  } catch {
    return {}
  }
}

// The same envelope the middleware writes, so one query finds both of this worker's reports.
const log = workerLog('portfolio-cms')

const planOf = (holder: User): ApiPlan => (isApiPlan(holder.plan) ? holder.plan : DEFAULT_API_PLAN)

const withinBurst = (plan: ApiPlan, { id, keyPrefix }: ResolvedKey['row']): Promise<boolean> => {
  const binding = limiterNameOf(plan)
  // A new key can get the id of one just deleted, and must not inherit what that one spent.
  const key = `${id}:${keyPrefix}`

  return withinRateLimit({ binding, key, limiter: limiters()[binding], log })
}

const refusal = (message: string, retryAfter: number, budget: Budget, now: Date): Response =>
  Response.json(
    { errors: [{ message }] },
    {
      headers: { ...meterHeaders(budget, now), 'Retry-After': String(retryAfter) },
      status: TOO_MANY_REQUESTS,
    },
  )

const paced = (answer: Response, headers: Record<string, string>): Response => {
  const answered = new Response(answer.body, answer)
  for (const [name, value] of Object.entries(headers)) {
    answered.headers.set(name, value)
  }
  return answered
}

const judge = async (payload: Payload, hit: ResolvedKey): Promise<Metered> => {
  const now = new Date()
  const day = usageDayOf(now)
  const plan = planOf(hit.holder)
  const used = await usedToday(payload, hit.holder.id, day)
  const budget = budgetOf(plan, used)
  const headers = meterHeaders(budgetOf(plan, used + 1), now)
  const spent = { day, headers, hit, payload }
  if (!(await withinBurst(plan, hit.row))) {
    return { ...spent, refusal: refusal(burstRefusal(plan), BURST_WINDOW_SECONDS, budget, now) }
  }
  if (overBudget(budget)) {
    const reset = secondsUntilNextUtcDay(now)
    return { ...spent, refusal: refusal(budgetRefusal(plan), reset, budget, now) }
  }
  return { ...spent, refusal: null }
}

const meterFor = async (token: string): Promise<Metered | 'unknown' | null> => {
  let payload: Payload | null = null
  try {
    payload = await getPayload({ config })
    const found = await lookUpKey(payload, token)
    if (found === 'unknown') {
      return found
    }
    return found === 'unheld' ? null : await judge(payload, found)
  } catch (error) {
    payload?.logger.error({ msg: 'api key meter failed, serving unmetered', err: error })
    return null
  }
}

const metered =
  (handler: RestHandler): RestHandler =>
  async (request, args) => {
    const token = bearerApiKey(request.headers)
    const meter = token === null ? null : await meterFor(token)
    if (meter === 'unknown') {
      return unknownKey()
    }
    if (meter === null) {
      return handler(request, args)
    }
    if (meter.refusal !== null) {
      return meter.refusal
    }
    const { day, headers, hit, payload } = meter
    const answer = await withResolvedKey(hit, () => handler(request, args))
    await recordOperation(payload, hit.row.id, hit.holder.id, day)
    return paced(answer, headers)
  }

export { metered }
