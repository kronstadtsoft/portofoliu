import { describe, expect, it } from 'vitest'
import { type ImportHolding, planImport, readImportRow } from '../src/holdingsImport'

const HELD: ImportHolding = {
  id: 1,
  name: 'ASML',
  symbol: 'ASML.AS',
  accountId: 5,
  quantity: 10,
  costBasis: { amount: 6000, currency: 'EUR' },
  manualValue: null,
}

const plan = (rows: readonly unknown[], holdings: readonly ImportHolding[] = [HELD]) =>
  planImport(rows.map(readImportRow), holdings, 5)

describe('reading one row', () => {
  it.each([
    [{}, 'no-name'],
    [{ name: 'House' }, 'value'],
    [{ symbol: 'ASML.AS' }, 'quantity'],
    [{ symbol: 'ASML.AS', quantity: -1 }, 'quantity'],
    [{ symbol: 'ASML.AS', quantity: '10' }, 'quantity'],
    [{ symbol: 'ASML.AS', quantity: 1, costBasis: { amount: 5, currency: 'XYZ' } }, 'cost'],
    [{ symbol: 'ASML.AS', quantity: 1, costBasis: { amount: 5 } }, 'cost'],
    [{ name: 'Loan', symbol: 'X', kind: 'liability', quantity: 1 }, 'debt-with-symbol'],
    [{ name: 'Car', kind: 'vehicle', manualValue: { amount: 1, currency: 'EUR' } }, 'kind'],
    ['ASML', 'no-name'],
  ])('refuses %j as %s', (row, problem) => {
    expect(readImportRow(row)).toMatchObject({ ok: false, problem })
  })

  it('names a row after its symbol, and lets the feed value it', () => {
    const manualValue = { amount: 7000, currency: 'EUR' }
    expect(readImportRow({ symbol: ' asml.as ', quantity: 0.5, manualValue })).toEqual({
      ok: true,
      row: {
        name: 'ASML.AS',
        symbol: 'ASML.AS',
        kind: 'stock',
        quantity: 0.5,
        costBasis: null,
        manualValue: null,
      },
    })
  })
})

describe('planning an import', () => {
  it('updates only what the row says differently', () => {
    const costBasis = { amount: 6000, currency: 'eur' }
    expect(plan([{ symbol: 'asml.as', quantity: 12, costBasis }]).lines).toEqual([
      {
        row: 1,
        name: 'ASML.AS',
        symbol: 'ASML.AS',
        action: 'update',
        holdingId: 1,
        changes: { quantity: { from: 10, to: 12 } },
      },
    ])
  })

  it('leaves a position that already matches, so an import can be repeated', () => {
    expect(plan([{ symbol: 'ASML.AS', quantity: 10 }]).lines).toMatchObject([
      { action: 'unchanged', holdingId: 1 },
    ])
  })

  it('creates what another account holds, and says so', () => {
    const rows = [{ symbol: 'ASML.AS', quantity: 10 }]
    expect(plan(rows, [{ ...HELD, accountId: null }])).toMatchObject({
      lines: [{ action: 'create', elsewhere: [1] }],
      notListed: [],
    })
  })

  it('matches a position valued by hand on its name, never on that of a priced one', () => {
    const cash = { ...HELD, id: 2, name: 'Cash', symbol: null }
    const manualValue = { amount: 50, currency: 'EUR' }
    const rows = [
      { name: 'cash', manualValue },
      { name: 'ASML', manualValue },
    ]
    expect(plan(rows, [HELD, cash]).lines).toMatchObject([
      { action: 'update', holdingId: 2, changes: { manualValue: { from: null, to: manualValue } } },
      { action: 'create' },
    ])
  })

  it('refuses rows and holdings it cannot tell apart', () => {
    const row = { symbol: 'ASML.AS', quantity: 1 }
    expect(plan([row, row]).lines).toMatchObject([
      { row: 1, action: 'problem', problem: 'repeated' },
      { row: 2, action: 'problem', problem: 'repeated' },
    ])
    expect(plan([row], [HELD, { ...HELD, id: 9 }]).lines).toMatchObject([
      { action: 'problem', problem: 'ambiguous' },
    ])
  })

  it('lists what the rows leave out and closes nothing', () => {
    expect(plan([])).toEqual({ lines: [], notListed: [{ id: 1, name: 'ASML' }] })
  })
})
