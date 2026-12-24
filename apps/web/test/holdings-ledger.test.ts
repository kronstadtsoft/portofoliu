import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createRoutesStub } from 'react-router'
import { describe, expect, it } from 'vitest'
import {
  type HoldingGroupView,
  type HoldingRowView,
  HoldingTable,
} from '../app/components/holdings-ledger'

const row = (id: number, name: string, value: number, owed = false): HoldingRowView => ({
  id,
  name,
  symbol: null,
  currency: 'EUR',
  quantity: 1,
  unitMultiplier: 1,
  value,
  owed,
  cost: null,
  gain: null,
  staleSince: null,
  flags: [],
  issues: [],
  kind: 'stock',
  closedOn: null,
  closedAt: null,
  about: '',
  noteId: null,
})

const group = (key: string, rows: readonly HoldingRowView[]): HoldingGroupView => {
  const gross = rows
    .filter((entry) => !entry.owed)
    .reduce((sum, entry) => sum + (entry.value ?? 0), 0)
  const owed = rows
    .filter((entry) => entry.owed)
    .reduce((sum, entry) => sum + (entry.value ?? 0), 0)
  return { key, title: key, meta: [], subtotal: gross - owed, gross, owed, unvaluedCount: 0, rows }
}

const BROKER = group('Broker', [
  row(1, 'Large private holding', 123_456_789.12),
  row(2, 'Fund', 300),
])

const BANK = group('Bank', [row(3, 'Savings', 100_000)])

const LOAN = group('Loan', [row(4, 'Mortgage', 50_000, true)])

const OWNED = BROKER.gross + BANK.gross

const render = (): string => {
  const Table = () =>
    createElement(HoldingTable, {
      groups: [BROKER, BANK, LOAN],
      baseCurrency: 'EUR',
      showCost: false,
      label: 'Holdings by account',
      owned: OWNED,
    })
  const Stub = createRoutesStub([{ path: '/holdings', Component: Table }])
  return renderToStaticMarkup(createElement(Stub, { initialEntries: ['/holdings'] }))
}

const textOf = (fragment: string): string =>
  fragment
    .replaceAll(/<[^>]+>/gu, ' ')
    .replaceAll(/\s+/gu, ' ')
    .trim()

/** The group's total row: its cells' text, in order. */
const totalRow = (html: string, title: string): string[] => {
  const body = html.slice(html.indexOf(`>${title}</h2>`))
  const head = body.slice(body.indexOf('data-group="head"'))
  const tr = head.slice(0, head.indexOf('</tr>'))
  return [...tr.matchAll(/<td[^>]*>(.*?)<\/td>/gsu)].map((match) => textOf(match[1] ?? ''))
}

describe('the holdings ledger', () => {
  const html = render()

  it('names its columns and scopes each group title to its rows', () => {
    const head = html.slice(html.indexOf('<thead>'), html.indexOf('</thead>'))
    expect(
      [...head.matchAll(/<th scope="col"[^>]*>(.*?)<\/th>/gsu)].map((m) => textOf(m[1] ?? '')),
    ).toEqual(['Holding', 'Symbol', 'Quantity', 'Value', 'Weight'])
    expect(html.match(/scope="rowgroup"/gu)?.length).toBe(9)
  })

  it('states a large value to the cent and, for narrow screens, in whole units', () => {
    expect(textOf(html)).toContain('123,456,789.12 EUR')
    expect(textOf(html)).toContain('123,456,789 EUR')
  })

  it('weighs every holding and every group against everything owned', () => {
    expect(totalRow(html, 'Broker').at(-1)).toBe('99.9%')
    expect(totalRow(html, 'Bank').at(-1)).toBe('0.1%')
    expect(totalRow(html, 'Loan').at(-1)).toBe('owed')
    expect(textOf(html)).toContain('Savings EUR — EUR 1 100,000.00 EUR 100,000 EUR 0.1%')
  })

  it('states a group of debts as what is owed', () => {
    expect(totalRow(html, 'Loan')).toContain('−50,000.00 EUR −50,000 EUR')
  })

  it('renders distinct stale provenance labels for price, FX rate, and manual value', () => {
    const staleGroup = group('Stale', [
      {
        ...row(10, 'US Stock', 1000),
        staleDetails: [
          {
            kind: 'price',
            since: {
              at: '2026-08-12T03:00:00.000Z',
              stamp: 'Wed 12 Aug, 06:00',
              day: 'Wed 12 Aug',
            },
          },
          {
            kind: 'fx',
            since: {
              at: '2026-08-10T07:00:00.000Z',
              stamp: 'Mon 10 Aug, 10:00',
              day: 'Mon 10 Aug',
            },
          },
        ],
      },
      {
        ...row(11, 'Flat', 200_000),
        staleDetails: [
          {
            kind: 'manual',
            since: { at: '2025-12-01T00:00:00.000Z', stamp: '1 Dec 2025', day: '1 Dec 2025' },
          },
        ],
      },
    ])
    const Table = () =>
      createElement(HoldingTable, {
        groups: [staleGroup],
        baseCurrency: 'EUR',
        showCost: false,
        label: 'Holdings by account',
        owned: staleGroup.gross,
      })
    const Stub = createRoutesStub([{ path: '/holdings', Component: Table }])
    const rendered = renderToStaticMarkup(createElement(Stub, { initialEntries: ['/holdings'] }))

    expect(rendered).toContain('price not refreshed since')
    expect(rendered).toContain('FX rate not refreshed since')
    expect(rendered).toContain('manual value from')
    expect(rendered).toContain('1 Dec 2025')
  })
})
