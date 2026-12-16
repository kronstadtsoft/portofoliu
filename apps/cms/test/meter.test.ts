import { API_PLAN_LIMITS, API_PLANS } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import {
  budgetOf,
  budgetRefusal,
  burstRefusal,
  limiterNameOf,
  meterHeaders,
  overBudget,
  remainingOf,
} from '../src/auth/meter'

const FREE_DAY = API_PLAN_LIMITS.free.operationsPerDay

const at = (iso: string): Date => new Date(iso)

describe('the daily budget a keyed request is weighed against', () => {
  it('serves the last operation the plan allows and refuses the one after it', () => {
    expect(overBudget({ limit: FREE_DAY, used: FREE_DAY - 1 })).toBe(false)
    expect(overBudget({ limit: FREE_DAY, used: FREE_DAY })).toBe(true)
  })

  it('refuses a count that somehow ran past the limit rather than serving again', () => {
    expect(overBudget({ limit: FREE_DAY, used: FREE_DAY + 1 })).toBe(true)
  })

  it('serves everything on an account that has spent nothing today', () => {
    expect(overBudget({ limit: FREE_DAY, used: 0 })).toBe(false)
    expect(remainingOf({ limit: FREE_DAY, used: 0 })).toBe(FREE_DAY)
  })

  it('reports what is left, and never a negative remainder', () => {
    expect(remainingOf({ limit: FREE_DAY, used: FREE_DAY - 1 })).toBe(1)
    expect(remainingOf({ limit: FREE_DAY, used: FREE_DAY })).toBe(0)
    expect(remainingOf({ limit: FREE_DAY, used: FREE_DAY + 5 })).toBe(0)
  })

  it('takes its limit from the plan the account is on', () => {
    expect(budgetOf('free', 7)).toEqual({ limit: FREE_DAY, used: 7 })
    expect(budgetOf('plus', 7).limit).toBe(API_PLAN_LIMITS.plus.operationsPerDay)
  })
})

describe('the burst limiter a plan selects', () => {
  it('sends a free key and a plus key to different buckets', () => {
    expect(limiterNameOf('free')).toBe('FREE_KEY_LIMITER')
    expect(limiterNameOf('plus')).toBe('PLUS_KEY_LIMITER')
  })

  it('names a binding for every plan, so no plan falls through unmetered', () => {
    const names = API_PLANS.map(limiterNameOf)

    expect(new Set(names).size).toBe(API_PLANS.length)
    for (const name of names) {
      expect(name.endsWith('_KEY_LIMITER'), name).toBe(true)
    }
  })
})

describe('the two refusals, which a human reading a log has to tell apart', () => {
  it('says which plan and which per-minute number the burst refusal is about', () => {
    expect(burstRefusal('free')).toBe(
      'This key is sending requests faster than the free plan allows (60 a minute). ' +
        'Wait a moment and try again.',
    )
    expect(burstRefusal('plus')).toContain('the plus plan')
    expect(burstRefusal('plus')).toContain('(300 a minute)')
  })

  it('says which plan and which daily number the budget refusal is about', () => {
    expect(budgetRefusal('free')).toBe(
      'This account has used all 1,000 API operations its free plan allows today. ' +
        'The count resets at midnight UTC.',
    )
    expect(budgetRefusal('plus')).toContain('all 20,000 API operations')
    expect(budgetRefusal('plus')).toContain('its plus plan')
  })

  it('blames the key for a burst and the account for a budget, which is where each lives', () => {
    for (const plan of API_PLANS) {
      expect(burstRefusal(plan).startsWith('This key'), plan).toBe(true)
      expect(budgetRefusal(plan).startsWith('This account'), plan).toBe(true)
      expect(budgetRefusal(plan)).toContain('midnight UTC')
    }
  })
})

describe('the headers an agent paces itself by', () => {
  it('reports the limit, what is left after this request, and the seconds to reset', () => {
    expect(meterHeaders(budgetOf('free', 41), at('2026-08-06T23:00:00.000Z'))).toEqual({
      'RateLimit-Limit': String(FREE_DAY),
      'RateLimit-Remaining': String(FREE_DAY - 41),
      'RateLimit-Reset': '3600',
    })
  })

  it('reports nothing left on the request that was refused for being over budget', () => {
    const headers = meterHeaders(budgetOf('free', FREE_DAY), at('2026-08-06T12:00:00.000Z'))

    expect(headers['RateLimit-Remaining']).toBe('0')
    expect(headers['RateLimit-Reset']).toBe('43200')
  })
})
