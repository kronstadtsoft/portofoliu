import { describe, expect, it } from 'vitest'
import { ALERT_RULES, type FiredAlert, firedSentence, readFiredSentence } from '../src/index'

const SAID = { symbol: 'BRK-B', price: '105.00', currency: 'USD' }

describe('readFiredSentence', () => {
  it.each(ALERT_RULES)('reads back what was written for %s', (rule) => {
    const fired: FiredAlert =
      rule === 'enters-buy-zone'
        ? { rule, ...SAID }
        : { rule, ...SAID, value: rule === 'day-move-exceeds-pct' ? '-10.0' : '100.00' }

    expect(readFiredSentence(firedSentence(fired))).toEqual(fired)
  })

  it('leaves alone a sentence that was written another way', () => {
    expect(readFiredSentence('ASML.AS moved +6.0% from the previous close')).toBeNull()
    expect(readFiredSentence('A rule fired')).toBeNull()
  })
})
