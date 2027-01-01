import { describe, expect, it } from 'vitest'
import { type ImportHolding, planImport, readImportRow } from '../src/holdingsImport'

const HELD: ImportHolding = {
  id: 1,
  name: 'ASML',
  symbol: 'ASML.AS',
  kind: 'stock',
  accountId: 5,
  quantity: 10,
  costBasis: { amount: 6000, currency: 'EUR' },
  manualValue: null,
  valuedOn: null,
}

const TODAY = '2026-12-24'

const plan = (rows: readonly unknown[], holdings: readonly ImportHolding[] = [HELD]) =>
  planImport(rows.map(readImportRow), holdings, 5, TODAY)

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
        kind: null,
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

  it('says when a new quantity leaves an old cost standing', () => {
    const costBasis = { amount: 5000, currency: 'EUR' }
    const held: ImportHolding = { ...HELD, costBasis: { amount: 5000, currency: 'EUR' } }
    const keeps = (row: object, holding: ImportHolding = held): boolean => {
      const [line] = plan([{ symbol: 'ASML.AS', ...row }], [holding]).lines
      return line?.action === 'update' && line.costKept === true
    }
    expect(keeps({ quantity: 12 })).toBe(true)
    expect(keeps({ quantity: 12, costBasis })).toBe(false)
    expect(keeps({ quantity: 12 }, { ...held, costBasis: null })).toBe(false)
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

  it('keeps a debt apart from an asset of the same name', () => {
    const manualValue = { amount: 200, currency: 'EUR' }
    const asset: ImportHolding = { ...HELD, id: 2, name: 'Revolut', symbol: null, kind: 'cash' }
    const debt: ImportHolding = { ...asset, id: 3, kind: 'liability' }
    const owed = { name: 'Revolut', kind: 'liability', manualValue }
    const owned = { name: 'Revolut', kind: 'cash', manualValue }

    expect(plan([owed, owned], [asset]).lines).toMatchObject([
      { action: 'create' },
      { action: 'update', holdingId: 2 },
    ])
    expect(plan([{ name: 'Revolut', manualValue }], [debt]).lines).toMatchObject([
      { action: 'update', holdingId: 3 },
    ])
    expect(plan([{ name: 'Revolut', manualValue }], [asset, debt]).lines).toMatchObject([
      { problem: 'ambiguous' },
    ])
  })

  it('dates a value that the list confirms, once a day', () => {
    const manualValue = { amount: 900, currency: 'RON' } as const
    const cash = { ...HELD, name: 'Cash', symbol: null, manualValue }
    const rows = [{ name: 'Cash', manualValue }]

    expect(plan(rows, [{ ...cash, valuedOn: '2026-01-05' }]).lines).toMatchObject([
      { action: 'update', changes: { valuedOn: { from: '2026-01-05', to: TODAY } } },
    ])
    expect(plan(rows, [{ ...cash, valuedOn: TODAY }]).lines).toMatchObject([
      { action: 'unchanged' },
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
