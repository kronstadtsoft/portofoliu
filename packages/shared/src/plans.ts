const API_PLANS = ['free', 'plus'] as const

type ApiPlan = (typeof API_PLANS)[number]

const API_PLAN_LABELS: Record<ApiPlan, string> = {
  free: 'Free',
  plus: 'Plus',
}

const DEFAULT_API_PLAN: ApiPlan = 'free'

interface ApiPlanLimits {
  readonly burstPerMinute: number
  readonly operationsPerDay: number
}

const API_PLAN_LIMITS: Record<ApiPlan, ApiPlanLimits> = {
  free: { burstPerMinute: 60, operationsPerDay: 1000 },
  plus: { burstPerMinute: 300, operationsPerDay: 20_000 },
}

const isApiPlan = (value: unknown): value is ApiPlan => API_PLANS.includes(value as ApiPlan)

const ISO_DAY_LENGTH = 10

const MS_PER_SECOND = 1000

const usageDayOf = (now: Date): string => now.toISOString().slice(0, ISO_DAY_LENGTH)

const secondsUntilNextUtcDay = (now: Date): number => {
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)
  return Math.max(1, Math.ceil((midnight - now.getTime()) / MS_PER_SECOND))
}

export type { ApiPlan, ApiPlanLimits }
export {
  API_PLAN_LABELS,
  API_PLAN_LIMITS,
  API_PLANS,
  DEFAULT_API_PLAN,
  isApiPlan,
  secondsUntilNextUtcDay,
  usageDayOf,
}
