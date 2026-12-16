import { getCloudflareContext } from '@opennextjs/cloudflare'
import { API_PLAN_LIMITS, type ApiPlan, secondsUntilNextUtcDay } from '@portfolio/shared'
import type { Payload } from 'payload'

interface Budget {
  readonly limit: number
  readonly used: number
}

const KEY_LIMITER_NAMES = {
  free: 'FREE_KEY_LIMITER',
  plus: 'PLUS_KEY_LIMITER',
} as const satisfies Record<ApiPlan, string>

type KeyLimiterName = (typeof KEY_LIMITER_NAMES)[ApiPlan]

const USAGE_SUM = 'SELECT SUM(operations) AS used FROM api_key_usage WHERE owner_id = ? AND day = ?'

const USAGE_UPSERT =
  'INSERT INTO api_key_usage (owner_id, api_key_id, day, operations, created_at, updated_at) ' +
  'VALUES (?, ?, ?, 1, ?, ?) ' +
  'ON CONFLICT (api_key_id, day) DO UPDATE ' +
  'SET operations = operations + 1, updated_at = excluded.updated_at'

const overBudget = (budget: Budget): boolean => budget.used >= budget.limit

const remainingOf = (budget: Budget): number => Math.max(0, budget.limit - budget.used)

const budgetOf = (plan: ApiPlan, used: number): Budget => ({
  limit: API_PLAN_LIMITS[plan].operationsPerDay,
  used,
})

const limiterNameOf = (plan: ApiPlan): KeyLimiterName => KEY_LIMITER_NAMES[plan]

const grouped = (value: number): string => value.toLocaleString('en-GB')

const burstRefusal = (plan: ApiPlan): string =>
  `This key is sending requests faster than the ${plan} plan allows ` +
  `(${grouped(API_PLAN_LIMITS[plan].burstPerMinute)} a minute). Wait a moment and try again.`

const budgetRefusal = (plan: ApiPlan): string =>
  `This account has used all ${grouped(API_PLAN_LIMITS[plan].operationsPerDay)} API operations ` +
  `its ${plan} plan allows today. The count resets at midnight UTC.`

const meterHeaders = (budget: Budget, now: Date): Record<string, string> => ({
  'RateLimit-Limit': String(budget.limit),
  'RateLimit-Remaining': String(remainingOf(budget)),
  'RateLimit-Reset': String(secondsUntilNextUtcDay(now)),
})

const ledger = (): D1Database => getCloudflareContext().env.D1

const usedToday = async (ownerId: number, day: string): Promise<number> => {
  const summed = await ledger()
    .prepare(USAGE_SUM)
    .bind(ownerId, day)
    .first<{ used: number | null }>()
  return summed?.used ?? 0
}

const recordOperation = async (
  payload: Payload,
  keyId: number,
  ownerId: number,
  day: string,
): Promise<void> => {
  const stamp = new Date().toISOString()
  try {
    await ledger().prepare(USAGE_UPSERT).bind(ownerId, keyId, day, stamp, stamp).run()
  } catch (error) {
    payload.logger.error({ msg: 'api key usage write failed', err: error, keyId })
  }
}

export type { Budget, KeyLimiterName }
export {
  budgetOf,
  budgetRefusal,
  burstRefusal,
  limiterNameOf,
  meterHeaders,
  overBudget,
  recordOperation,
  remainingOf,
  usedToday,
}
