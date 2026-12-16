import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createRoutesStub } from 'react-router'
import { describe, expect, it } from 'vitest'
import {
  type HoldingGroupView,
  type HoldingRowView,
  HoldingTable,
} from '../app/components/holdings-ledger'

const LARGE = 123_456_789.12

const row: HoldingRowView = {
  id: 1,
  name: 'Large private holding',
  symbol: null,
  currency: 'EUR',
  quantity: 1,
  unitMultiplier: 1,
  value: LARGE,
  owed: false,
  cost: { amount: 100_000_000, currency: 'EUR' },
  gain: { amount: 23_456_789.12, currency: 'EUR', pct: 23.5 },
  staleSince: null,
  flags: [],
  closedOn: null,
}

const group: HoldingGroupView = {
  key: 'broker',
  title: 'Broker',
  meta: [],
  subtotal: LARGE,
  gross: LARGE,
  owed: 0,
  unvaluedCount: 0,
  rows: [row],
}

const render = (): string => {
  const Table = () =>
    createElement(HoldingTable, {
      groups: [group],
      baseCurrency: 'EUR',
      showCost: true,
      label: 'Holdings by account',
    })
  const Stub = createRoutesStub([{ path: '/holdings', Component: Table }])
  return renderToStaticMarkup(createElement(Stub, { initialEntries: ['/holdings'] }))
}

const cells = (html: string): string[] =>
  [...html.matchAll(/<t[dh](?:\s[^>]*)?>/gu)].map((m) => m[0])

describe('the holdings ledger', () => {
  const html = render()

  it('shows cents beside the full ledger and whole units where the column is narrow', () => {
    expect(html).toMatch(/max-lg:hidden">123,456,789\.12<span/u)
    expect(html).toMatch(/lg:hidden">123,456,789<span/u)
  })

  it('never lets a value or a weight wrap, so each column keeps one right edge', () => {
    const right = cells(html).filter((cell) => cell.includes('text-right'))
    expect(right.length).toBeGreaterThan(0)
    for (const cell of right) {
      expect(cell).toContain('whitespace-nowrap')
    }
  })

  it('gives a phone the group name on a row of its own, above the subtotal', () => {
    expect(html).toMatch(/<tr class="sm:hidden"><th scope="rowgroup" colSpan="3"/u)
    const head = html.slice(html.indexOf('data-group="head"'))
    expect(head.slice(0, head.indexOf('</tr>'))).toContain('123,456,789')
  })

  it('lets the holding column take the slack instead of fixing every width', () => {
    expect(html).not.toContain('table-fixed')
    expect(cells(html)[0]).toContain('w-full')
  })
})
