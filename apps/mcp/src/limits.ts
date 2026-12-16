import type { CmsError, RateLimitState } from './cms'

const SECONDS_PER_MINUTE = 60

const SECONDS_PER_HOUR = 3600

const BURST_WINDOW_SECONDS = 60

type RefusalKind = 'budget' | 'burst'

const kindOf = (rateLimit: RateLimitState): RefusalKind =>
  rateLimit.remaining === 0 ? 'budget' : 'burst'

const waitOf = (rateLimit: RateLimitState, kind: RefusalKind): number => {
  const stated = rateLimit.retryAfterSeconds ?? rateLimit.resetSeconds

  if (stated !== null && stated > 0) {
    return stated
  }

  return kind === 'burst' ? BURST_WINDOW_SECONDS : SECONDS_PER_HOUR
}

const counted = (count: number, unit: string): string => `${count} ${unit}${count === 1 ? '' : 's'}`

const spellWait = (seconds: number): string => {
  if (seconds <= SECONDS_PER_MINUTE) {
    return counted(seconds, 'second')
  }

  if (seconds < SECONDS_PER_HOUR) {
    return counted(Math.ceil(seconds / SECONDS_PER_MINUTE), 'minute')
  }

  return counted(Math.ceil(seconds / SECONDS_PER_HOUR), 'hour')
}

const burstAdvice = (wait: number): string =>
  `This is the per-minute burst limit, so it clears on its own. Wait ${spellWait(wait)} ` +
  '(Retry-After: ' +
  `${wait}) and make the same call again. Batching several questions into fewer tool calls ` +
  'is what stops it happening again.'

const budgetAdvice = (wait: number): string =>
  "This is the account's daily operation budget, not a burst — it does not clear for " +
  `${spellWait(wait)} (Retry-After: ${wait}), when the count resets at midnight UTC. Retrying ` +
  'before then will be refused again. Stop calling this server, tell the person what happened, ' +
  'and work from figures you already have.'

const budgetLine = (rateLimit: RateLimitState): string =>
  rateLimit.limit === null
    ? ''
    : ` The account is allowed ${rateLimit.limit} operations a day and has ` +
      `${rateLimit.remaining ?? 0} left.`

const rateLimitRefusal = (error: CmsError): string => {
  const kind = kindOf(error.rateLimit)
  const wait = waitOf(error.rateLimit, kind)
  const advice = kind === 'burst' ? burstAdvice(wait) : budgetAdvice(wait)

  return `Portofoliu refused this call: ${error.detail} ${advice}${budgetLine(error.rateLimit)}`
}

export { rateLimitRefusal }
