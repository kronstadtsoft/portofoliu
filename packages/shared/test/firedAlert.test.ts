import { describe, expect, it } from 'vitest'
import {
  ALERT_RULES,
  type FiredAlert,
  firedSentence,
  firedText,
  readFiredSentence,
} from '../src/index'

const SAID = { symbol: 'BRK-B', price: '105.00', currency: 'USD' }

describe('readFiredSentence', () => {
  it.each(ALERT_RULES)('reads back what was written for %s', (rule) => {
    const fired: FiredAlert =
      rule === 'enters-buy-zone'
        ? { rule, ...SAID }
        : { rule, ...SAID, value: rule === 'day-move-exceeds-pct' ? '-10.0' : '100.00' }

    expect(readFiredSentence(firedSentence(fired))).toEqual(fired)
  })

  it.each([
    'AAPL crossed above 1.2.3 at 105.00 USD',
    'AAPL crossed below 100.00 at . USD',
    'AAPL crossed below ... at 105.00 USD',
    'AAPL moved +-6.0% from the previous close, at 105.00 USD',
    'AAPL moved .% from the previous close, at 105.00 USD',
    'AAPL entered the buy zone at 105. USD',
    `AAPL entered the buy zone at ${'9'.repeat(400)} USD`,
  ])('reads no number out of %s', (sentence) => {
    expect(readFiredSentence(sentence)).toBeNull()
  })

  it('leaves alone a sentence that was written another way', () => {
    expect(readFiredSentence('ASML.AS moved +6.0% from the previous close')).toBeNull()
    expect(readFiredSentence('A rule fired')).toBeNull()
  })
})

describe('firedText', () => {
  it('says a stored sentence in the language of the phone', () => {
    const crossed = 'VWCE.DE crossed below 1200.50 at 1199.00 EUR'
    const moved = 'AAPL moved +6.0% from the previous close, at 105.00 USD'
    expect(firedText(crossed, 'ro')).toBe('VWCE.DE a scăzut sub 1.200,50, la 1.199,00\u00A0EUR')
    expect(firedText(moved, 'ro')).toBe(
      'AAPL s-a mișcat cu +6,0% față de închiderea precedentă, la 105,00\u00A0USD',
    )
    expect(firedText('ASML.AS entered the buy zone at 620.00 EUR', 'en')).toBe(
      'ASML.AS entered the buy zone, at 620.00\u00A0EUR',
    )
  })

  it.each(['Something else fired', 'AAPL crossed above 1.2.3 at 105.00 USD'])(
    'leaves %s as it came',
    (text) => {
      expect(firedText(text, 'ro')).toBe(text)
      expect(firedText(text, 'en')).toBe(text)
    },
  )
})
