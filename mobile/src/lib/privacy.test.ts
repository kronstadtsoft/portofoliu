import { describe, expect, it } from 'bun:test'
import { maskMoney } from './privacy'

describe('privacy mode masking', () => {
  it('returns the original formatted string when not hidden', () => {
    expect(maskMoney('153,574\u00A0EUR', false, 'EUR')).toBe('153,574\u00A0EUR')
    expect(maskMoney('−25,000\u00A0EUR', false)).toBe('−25,000\u00A0EUR')
  })

  it('masks numeric amounts while preserving optional currency code', () => {
    expect(maskMoney('153,574\u00A0EUR', true, 'EUR')).toBe('•••••\u00A0EUR')
    expect(maskMoney('153,574\u00A0EUR', true)).toBe('•••••')
  })
})
