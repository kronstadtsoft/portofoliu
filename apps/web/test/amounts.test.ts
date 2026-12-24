import { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AmountsProvider } from '../app/components/amounts'
import { Quantity } from '../app/components/holdings-ledger'
import { Money } from '../app/components/ui'
import { hidesAmounts } from '../app/lib/cookies.server'
import { hideAmountsCookie } from '../app/lib/hide-amounts'

const Figures = () =>
  createElement(
    Fragment,
    null,
    createElement(Money, { amount: 4321, currency: 'EUR', personal: true }),
    createElement(Money, { amount: 987, currency: 'USD' }),
    createElement(Quantity, { quantity: 55 }),
  )

const Page = ({ hidden }: { hidden: boolean }) =>
  AmountsProvider({ initiallyHidden: hidden, children: createElement(Figures) })

const render = (hidden: boolean): string => renderToStaticMarkup(createElement(Page, { hidden }))

describe('hiding amounts', () => {
  it('covers sums and quantities, and leaves market prices and currencies readable', () => {
    const html = render(true)
    expect(html).not.toContain('4,321')
    expect(html).not.toContain('55')
    expect(html).toContain('987.00')
    expect(html).toContain('EUR')
    expect(html).toContain('hidden')
  })

  it('shows everything by default', () => {
    const html = render(false)
    expect(html).toContain('4,321.00')
    expect(html).toContain('55')
  })

  it('is read back from the cookie the page writes', () => {
    const asked = (Cookie: string) =>
      hidesAmounts(new Request('https://portofoliu.test/', { headers: { Cookie } }))
    expect(asked(hideAmountsCookie(true).split(';')[0] ?? '')).toBe(true)
    expect(asked('other=1')).toBe(false)
    expect(hideAmountsCookie(false)).toContain('Max-Age=0')
  })
})
