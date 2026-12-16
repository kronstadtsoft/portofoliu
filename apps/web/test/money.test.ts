import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { formatShare } from '../app/components/charts'
import { Delta, Money } from '../app/components/ui'
import { formatNumber, formatSignedPct } from '../app/lib/formats'

/** The text between the tags our own components rendered. */
const text = (html: string): string => html.split(/<[^>]*>/u).join('')

describe('negative figures', () => {
  it('print a balance owed as a negative with a true minus sign', () => {
    const html = renderToStaticMarkup(
      createElement(Money, { amount: 310_000, currency: 'EUR', owed: true }),
    )

    expect(text(html)).toBe('−310,000.00EUR')
  })

  it('never print a hyphen for a minus', () => {
    expect(
      text(renderToStaticMarkup(createElement(Money, { amount: -6300, currency: 'EUR' }))),
    ).toBe('−6,300.00EUR')
    expect(text(renderToStaticMarkup(createElement(Delta, { pct: -1.5 })))).toBe('−1.50%')
    expect(formatSignedPct(-3.25)).toBe('−3.3%')
    expect(formatNumber(-0.5, 1)).toBe('−0.5')
  })
})

describe('a legend share', () => {
  it('shows a sliver as under a tenth of a percent, never as zero', () => {
    expect(formatShare(1, 10_000)).toBe('<0.1%')
    expect(formatShare(0, 10_000)).toBe('0.0%')
    expect(formatShare(2500, 10_000)).toBe('25.0%')
  })
})
