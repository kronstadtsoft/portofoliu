import { describeError } from './http'
import { bindingMissing, type WorkerLog } from './log'

/**
 * Structural, so this package keeps its runtime-neutral tsconfig. Cloudflare's own
 * `RateLimit` satisfies it without the workers types being pulled in here.
 */
interface RateLimiter {
  readonly limit: (options: { readonly key: string }) => Promise<{ readonly success: boolean }>
}

interface RateLimitCheck {
  readonly binding: string
  readonly key: string
  readonly limiter: RateLimiter | undefined
  readonly log: WorkerLog
}

/**
 * Fails open on purpose: a limiter that is missing or broken must not take down login.
 */
const withinRateLimit = async ({
  binding,
  key,
  limiter,
  log,
}: RateLimitCheck): Promise<boolean> => {
  if (limiter === undefined) {
    log(
      'error',
      bindingMissing(binding, 'ratelimits', 'the requests it meters are being served unlimited'),
    )
    return true
  }
  try {
    const { success } = await limiter.limit({ key })
    return success
  } catch (error) {
    log('error', `${binding} did not answer, so this request was served unlimited.`, {
      err: describeError(error),
    })
    return true
  }
}

export type { RateLimiter }
export { withinRateLimit }
