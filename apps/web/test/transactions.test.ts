import {
  type CurrencyCode,
  type LedgerTransaction,
  ledgerTransactionOf,
  receivedIncome,
  type TransactionType,
} from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import type { HoldingDoc } from '../app/lib/cms-docs.server'
import {
  correctionIn,
  distinctNames,
  holdingChoices,
  incomeRows,
  newEntryIn,
  onForm,
  savedLine,
} from '../app/lib/transactions'

const formOf = (fields: Record<string, string>): FormData => {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) {
    form.set(name, value)
  }
  return form
}

const BUY = {
  holding: '7',
  type: 'buy',
  date: '2026-03-02',
  quantity: '1.5',
  'paid.amount': '300',
  'paid.currency': 'EUR',
}

let nextId = 1

const entry = (
  type: TransactionType,
  day: string,
  amount: number,
  currency: CurrencyCode = 'EUR',
  holdingId = 7,
): LedgerTransaction => ({
  id: nextId++,
  holdingId,
  type,
  day,
  amount,
  currency,
  quantity: null,
  changesHolding: true,
  notes: null,
  taxWithheld: null,
  recordedAt: null,
  updatedAt: null,
})

describe('what the form sends', () => {
  it('sends a trade, and whether it changes the holding', () => {
    expect(newEntryIn(formOf(BUY))).toEqual({
      ok: true,
      value: {
        holding: 7,
        type: 'buy',
        date: '2026-03-02T00:00:00.000Z',
        quantity: 1.5,
        amount: 300,
        currency: 'EUR',
        taxWithheld: null,
        notes: null,
        changesHolding: true,
      },
    })
    const included = newEntryIn(formOf({ ...BUY, included: 'true' }))
    expect(included.ok && included.value['changesHolding']).toBe(false)
  })

  it('leaves the units out of an entry that is not a trade', () => {
    const read = correctionIn(formOf({ ...BUY, type: 'dividend' }))
    expect(read.ok && read.value['quantity']).toBeNull()
  })

  it('sends the tax withheld from income, and leaves it out of a trade', () => {
    const paid = correctionIn(formOf({ ...BUY, type: 'dividend', taxWithheld: '4.5' }))
    expect(paid.ok && paid.value['taxWithheld']).toBe(4.5)
    const traded = correctionIn(formOf({ ...BUY, taxWithheld: '4.5' }))
    expect(traded.ok && traded.value['taxWithheld']).toBeNull()
  })

  it.each([
    ['holding', { holding: '' }],
    ['date', { date: '' }],
    ['quantity', { quantity: '' }],
    ['quantity', { quantity: 'two' }],
    ['paid.amount', { 'paid.amount': '' }],
  ])('names the field %s when it cannot be read', (field, change) => {
    const read = newEntryIn(formOf({ ...BUY, ...change }))
    expect(!read.ok && Object.keys(read.failure.fields)).toEqual([field])
  })

  it('puts what the CMS refused against the field the form shows', () => {
    expect(
      onForm({ message: null, fields: { currency: 'EUR only', quantity: 'Too many' } }),
    ).toEqual({ message: null, fields: { 'paid.currency': 'EUR only', quantity: 'Too many' } })
  })
})

describe('reading a stored entry', () => {
  it('reads one with its holding, and drops one it cannot read', () => {
    expect(
      ledgerTransactionOf({
        id: 1,
        holding: { id: 7 },
        type: 'sell',
        date: '2026-03-02T00:00:00.000Z',
        quantity: 2,
        amount: 10,
        currency: 'USD',
        changesHolding: true,
      }),
    ).toMatchObject({ holdingId: 7, day: '2026-03-02', quantity: 2, changesHolding: true })
    expect(
      ledgerTransactionOf({ id: 1, holding: 7, type: 'gift', amount: 1, currency: 'EUR' }),
    ).toBeNull()
  })
})

describe('income', () => {
  const names = new Map([
    [7, 'World ETF'],
    [8, 'Savings'],
  ])
  const factorOf = (currency: CurrencyCode) =>
    currency === 'EUR' ? 1 : currency === 'USD' ? 0.5 : null

  it('adds up by year and by holding, at one rate per currency', () => {
    const income = receivedIncome(
      [
        entry('dividend', '2026-06-01', 100, 'USD'),
        entry('interest', '2026-01-01', 20, 'EUR', 8),
        entry('dividend', '2025-12-24', 7),
        entry('dividend', '2025-12-25', 3),
        entry('buy', '2026-02-01', 999),
        entry('dividend', '2026-02-01', 40, 'JPY'),
      ],
      factorOf,
      '2026-12-24',
    )
    expect(incomeRows(income, names)).toEqual({
      lastYear: 73,
      byYear: [
        { key: '2026', label: '2026', amount: 70, tax: null },
        { key: '2025', label: '2025', amount: 10, tax: null },
      ],
      byHolding: [
        { key: '7', label: 'World ETF', amount: 53 },
        { key: '8', label: 'Savings', amount: 20 },
      ],
      unconverted: 1,
    })
  })

  it('adds up the tax withheld apart from what was received', () => {
    const income = receivedIncome(
      [
        { ...entry('dividend', '2026-06-01', 85, 'USD'), taxWithheld: 15 },
        { ...entry('interest', '2026-05-01', 9), taxWithheld: 1 },
        entry('dividend', '2026-04-01', 5),
        entry('dividend', '2025-04-01', 5),
      ],
      factorOf,
      '2026-12-24',
    )
    expect(income?.byYear).toEqual([
      { year: '2026', amount: 56.5, tax: 8.5 },
      { year: '2025', amount: 5, tax: null },
    ])
  })

  it('waits for the day that income is dated', () => {
    const early = [entry('dividend', '2026-12-24', 5), entry('dividend', '2026-12-25', 9)]
    expect(receivedIncome(early, factorOf, '2026-12-24')).toMatchObject({ lastYear: 5 })
  })

  it('is absent when nothing was received', () => {
    const bought = [entry('buy', '2026-02-01', 9)]
    expect(incomeRows(receivedIncome(bought, factorOf, '2026-12-24'), names)).toBeNull()
  })
})

describe('distinctNames', () => {
  it('adds the account only where two holdings share a name', () => {
    const rows = [
      { id: 1, name: 'World ETF', accountId: 3 },
      { id: 2, name: 'World ETF', accountId: null },
      { id: 3, name: 'Savings', accountId: 3 },
    ]
    expect([...distinctNames(rows, [{ id: 3, name: 'Broker' }]).values()]).toEqual([
      'World ETF (Broker)',
      'World ETF (Held directly)',
      'Savings',
    ])
  })
})

describe('the holdings a transaction can belong to', () => {
  const holding = (change: Partial<HoldingDoc>): HoldingDoc =>
    ({
      id: 1,
      name: 'A',
      kind: 'stock',
      valuation: 'price-feed',
      costBasis: null,
      manualValue: null,
      closedAt: null,
      ...change,
    }) as HoldingDoc

  it('lists open ones first, names closed ones and leaves debts out', () => {
    const choices = holdingChoices(
      [
        holding({ id: 1, closedAt: '2026-01-01' }),
        holding({ id: 2, kind: 'liability' }),
        holding({ id: 3, name: 'B', costBasis: { amount: 1, currency: 'RON' } }),
      ],
      new Map([[3, 'B (Broker)']]),
      () => 'USD',
    )
    expect(choices).toEqual([
      {
        value: '3',
        own: true,
        name: 'B (Broker)',
        closed: false,
        label: 'B (Broker)',
        currency: 'RON',
        byHand: false,
      },
      {
        value: '1',
        name: 'A',
        closed: true,
        label: 'A (closed)',
        own: true,
        currency: 'USD',
        byHand: false,
      },
    ])
  })
})

describe('what is said after a save', () => {
  it('says whether the holding changed', () => {
    const added = { kind: 'added', id: 1 } as const
    const buy = entry('buy', '2026-02-01', 9)
    expect(savedLine(added, buy, false)).toContain('added it to the holding')
    expect(savedLine(added, { ...buy, changesHolding: false }, false)).toBe(
      'Recorded the transaction.',
    )
    expect(savedLine(added, { ...buy, type: 'sell' }, true)).toContain('the holding is closed')
    expect(savedLine({ kind: 'deleted', id: null }, undefined, false)).toContain('was not changed')
    expect(savedLine(null, buy, false)).toBeNull()
  })
})
