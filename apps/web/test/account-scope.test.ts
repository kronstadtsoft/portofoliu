import { describe, expect, it } from 'vitest'
import { inScope, scopeOf } from '../app/lib/account-scope'

describe('the account a page is about', () => {
  it('is read from the address, and nothing else is taken for one', () => {
    expect(scopeOf('12')).toBe(12)
    expect(scopeOf('direct')).toBe('direct')
    for (const raw of [null, undefined, '', '0', '-1', '1e3', 'none']) {
      expect(scopeOf(raw)).toBeNull()
    }
  })

  it('keeps the holdings in no account apart from every account', () => {
    expect([null, 12, 13].map((accountId) => inScope({ accountId }, 'direct'))).toEqual([
      true,
      false,
      false,
    ])
    expect([null, 12, 13].map((accountId) => inScope({ accountId }, 12))).toEqual([
      false,
      true,
      false,
    ])
    expect([null, 12].every((accountId) => inScope({ accountId }, null))).toBe(true)
  })
})
