import {
  historyHoldingField,
  type LedgerTransaction,
  learnImport,
  NO_IMPORT_MEMORY,
  newEntriesIn,
  planHistory,
} from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import type { HoldingDoc } from '../app/lib/cms-docs.server'
import type { CmsReader } from '../app/lib/cms-read.server'
import { ADD, ALIKE, CAN_ADD, newKindField, newSymbolField } from '../app/lib/new-holdings'
import { checkAdditions } from '../app/lib/new-holdings.server'
import {
  historySelects,
  historySummary,
  type ReadHistory,
  readFrom,
  readHistory,
} from '../app/lib/transactions-import'

const holding = (id: number, over: Partial<HoldingDoc>): HoldingDoc => ({
  id,
  name: `Holding ${id}`,
  accountId: null,
  kind: 'stock',
  valuation: 'price-feed',
  lifecycle: 'active',
  symbol: null,
  unitMultiplier: null,
  quantity: 5,
  costBasis: null,
  manualValue: null,
  manualValueAsOf: null,
  closedAt: null,
  createdAt: null,
  updatedAt: null,
  splitDecisions: {},
  splitRatios: {},
  sectors: null,
  countries: null,
  dividendSkipped: null,
  ...over,
})

const HOLDINGS = [
  holding(1, { symbol: 'VWCE.DE', name: 'All-World' }),
  holding(2, { symbol: 'NVDA', name: 'Nvidia' }),
  holding(3, { name: 'Loan', kind: 'liability' }),
]

const LIST = [
  'Date,Type,Symbol,Name,Quantity,Amount,Currency',
  '2025-03-03,Sell,VWCE,,2,260,EUR',
  '2025-03-03,Buy,VWCE,,2,250,EUR',
  '2025-02-14,Buy,VWCE,,5,643.5,EUR',
  '2025-02-14,Buy,,Nvidia,1,100,USD',
  '2025-02-13,Buy,MSFT,Microsoft,1,400,USD',
  '2025-02-12,Deposit,,,,1000,EUR',
].join('\n')

/** The form as the page drawn from a list posts it, with what the member changed on it. */
const posted = (
  list: ReadHistory,
  changes: Record<string, string> = {},
  leftOut: readonly number[] = [],
): FormData => {
  const form = new FormData()
  const { reading } = list
  const fields: Record<string, string> = {
    readFrom: readFrom(reading.columns),
    decimalMark: reading.decimalMark ?? '',
    guessedMark: list.guessedMark ?? '',
    dayOrder: reading.dayOrder ?? '',
    guessedOrder: list.guessedOrder ?? '',
    currency: reading.currency,
    ...Object.fromEntries(historySelects(list).map(({ name, value }) => [name, value])),
    ...Object.fromEntries(
      list.instruments.map(({ holdingId }, place) => [
        historyHoldingField(place),
        String(holdingId ?? ''),
      ]),
    ),
    ...changes,
  }
  for (const [name, value] of Object.entries(fields)) {
    form.set(name, value)
  }
  for (const { key } of list.instruments) {
    form.append('instrument', key)
  }
  for (const { at, state } of planHistory(list.rows, [])) {
    if (state === 'new' || state === 'left-out') {
      form.append('offered', String(at))
      if (!leftOut.includes(at)) {
        form.append('include', String(at))
      }
    }
  }
  return form
}

const read = (form = new FormData(), text = LIST) => readHistory(form, text, 'EUR', HOLDINGS)

const states = (list: ReadHistory, recorded: readonly LedgerTransaction[] = []) =>
  planHistory(list.rows, recorded).map(({ state }) => state)

const entry = (over: Partial<LedgerTransaction>): LedgerTransaction => ({
  id: 1,
  holdingId: 1,
  type: 'buy',
  day: '2025-02-14',
  quantity: 5,
  amount: 643.5,
  currency: 'EUR',
  changesHolding: true,
  notes: null,
  taxWithheld: null,
  recordedAt: null,
  updatedAt: null,
  ...over,
})

describe('a history of transactions', () => {
  it('finds the holding by its symbol without the market, or by its name', () => {
    const list = read()
    expect(list.instruments).toMatchObject([
      { key: 'vwce', label: 'VWCE', rows: 3, holdingId: 1 },
      { key: 'nvidia', label: 'Nvidia', rows: 1, holdingId: 2 },
      { key: 'msft', label: 'MSFT · Microsoft', rows: 1, holdingId: null },
    ])
    expect(states(list)).toEqual(['new', 'new', 'new', 'new', 'no-holding', 'type'])
    expect(historySummary(planHistory(list.rows, []))).toBe(
      '4 new transactions, 1 row without a holding, 1 row that is not imported',
    )
  })

  it('does not choose between two holdings of one symbol, unless one is closed', () => {
    const twin = holding(4, { symbol: 'VWCE.DE' })
    const idOf = (other: HoldingDoc) =>
      readHistory(new FormData(), LIST, 'EUR', [...HOLDINGS, other]).instruments[0]?.holdingId
    expect(idOf(twin)).toBeNull()
    expect(idOf({ ...twin, closedAt: '2025-01-01' })).toBe(1)
  })

  it('keeps what the member picked and left out, and offers rows of a new holding', () => {
    const form = posted(
      read(),
      { [historyHoldingField(2)]: '2', [historyHoldingField(1)]: '' },
      [0],
    )
    expect(states(read(form))).toEqual(['left-out', 'new', 'new', 'no-holding', 'new', 'type'])
  })

  it('never takes a debt or an unknown holding from the form', () => {
    expect(
      read(posted(read(), { [historyHoldingField(0)]: '3' })).instruments[0]?.holdingId,
    ).toBeNull()
    expect(
      read(posted(read(), { [historyHoldingField(0)]: '99' })).instruments[0]?.holdingId,
    ).toBeNull()
  })

  it('leaves alone what is recorded, once for each time it is', () => {
    const [head = '', first = '', ...rest] = LIST.split('\n')
    const list = read(new FormData(), [head, first, first, ...rest].join('\n'))
    const sale = { type: 'sell', day: '2025-03-03', quantity: 2, amount: 260 } as const
    // The list starts with the latest, so the second of the two is the one saved first.
    expect(states(list, [entry(sale)]).slice(0, 2)).toEqual(['new', 'recorded'])
    expect(states(list, [entry(sale), entry({ ...sale, id: 2 })]).slice(0, 2)).toEqual([
      'recorded',
      'recorded',
    ])
    // The member left one of them out, so the recorded one is the other.
    const ticked = read(posted(list, {}, [1]), [head, first, first, ...rest].join('\n'))
    expect(states(ticked, [entry(sale)]).slice(0, 2)).toEqual(['recorded', 'left-out'])
    expect(states(list, [entry({ ...sale, holdingId: 2 })]).slice(0, 2)).toEqual(['new', 'new'])
  })

  it('does not take one share class or market for another', () => {
    const idFor = (listed: string, held: string, name = '') =>
      readHistory(
        new FormData(),
        `Date,Type,Symbol,Name,Quantity,Amount\n2025-01-03,Buy,${listed},${name},1,10`,
        'EUR',
        [holding(1, { symbol: held, name: name || 'Held' })],
      ).instruments[0]?.holdingId
    expect(idFor('BRK.B', 'BRK.A')).toBeNull()
    expect(idFor('VOD.L', 'VOD.DE')).toBeNull()
    expect(idFor('VOD', 'VOD.L')).toBe(1)
    expect(idFor('T', 'T.TO')).toBeNull()
    expect(idFor('BRK.B', 'BRK.A', 'Berkshire')).toBeNull()
  })

  it('offers a holding for rows without a name, and refuses a day to come', () => {
    const list = read(new FormData(), 'Date,Type,Amount\n2025-01-03,Fee,2\n2999-01-03,Fee,2')
    expect(list.instruments).toMatchObject([{ label: 'Rows without a name', rows: 1 }])
    expect(states(list)).toEqual(['no-holding', 'date'])
  })

  it('saves the oldest first and turns the order of a day around with the list', () => {
    expect(newEntriesIn(planHistory(read().rows, [])).map(({ at }) => at)).toEqual([2, 3, 1, 0])
    const [head = '', ...lines] = LIST.split('\n')
    const oldestFirst = [head, ...lines.reverse()].join('\n')
    const list = read(new FormData(), oldestFirst)
    expect(newEntriesIn(planHistory(list.rows, [])).map(({ at }) => at)).toEqual([2, 3, 4, 5])
  })

  it('saves the trades of one day by their times, or by how the days of the list run', () => {
    const order = (...lines: readonly string[]) =>
      newEntriesIn(
        planHistory(
          read(new FormData(), ['Date,Time,Type,Symbol,Quantity,Amount', ...lines].join('\n')).rows,
          [],
        ),
      ).map(({ at }) => at)
    const buy = 'Buy,NVDA,1,100'
    expect(order(`2025-03-03,15:00,${buy}`, `2025-03-03,09:30,${buy}`)).toEqual([1, 0])
    // The midnight of a spreadsheet is no time, and a dividend without one takes nothing away.
    expect(
      order(
        `2025-03-03 00:00:00,15:00,${buy}`,
        '2025-03-03 00:00:00,,Dividend,NVDA,,5',
        `2025-03-03 00:00:00,09:30,${buy}`,
      ).filter((at) => at !== 1),
    ).toEqual([2, 0])
    // Grouped by what was bought, latest first in each group. The jumps between groups say nothing.
    const other = 'Buy,VWCE.DE,1,100'
    expect(
      order(
        `2025-01-05,,${buy}`,
        `2025-01-05,,${buy}`,
        `2025-03-10,,${other}`,
        `2025-03-10,,${other}`,
        `2025-03-02,,${other}`,
      ),
    ).toEqual([1, 0, 4, 3, 2])
  })

  it('takes the order of day and month from the member', () => {
    const text = 'Date,Type,Symbol,Quantity,Amount\n03/04/2025,Buy,NVDA,1,100'
    const list = read(new FormData(), text)
    expect(states(list)).toEqual(['date'])
    const fixed = read(posted(list, { dayOrder: 'day-first' }), text)
    expect(states(fixed)).toEqual(['new'])
    expect(fixed.rows[0]?.read).toMatchObject({ day: '2025-04-03' })
  })
})

describe('a list of trades with ISINs and headings of its own', () => {
  const ODD = [
    'Dag,Soort,Product,ISIN,Aantal,Totaal',
    '03/04/2025,Buy,Some fund,IE00BK5BQT80,2,250',
  ].join('\n')

  it('is read the second time as the member had it read the first time', () => {
    const first = readHistory(new FormData(), ODD, 'EUR', HOLDINGS)
    expect(first.remembered).toBe(false)
    const form = posted(first, {
      'column.date': '0',
      'column.type': '1',
      'column.quantity': '4',
      'column.amount': '5',
    })
    const mapped = readHistory(form, ODD, 'EUR', HOLDINGS)
    const answered = readHistory(posted(mapped, { dayOrder: 'day-first' }), ODD, 'EUR', HOLDINGS)
    const linked = posted(answered, { [historyHoldingField(0)]: '1' })
    const { learnt } = readHistory(linked, ODD, 'EUR', HOLDINGS)
    expect(learnt.symbols).toEqual({ IE00BK5BQT80: 'VWCE.DE' })

    const memory = learnImport(NO_IMPORT_MEMORY, learnt) ?? NO_IMPORT_MEMORY
    const again = readHistory(new FormData(), ODD, 'EUR', HOLDINGS, memory)
    expect(again.remembered).toBe(true)
    expect(again.rows[0]).toMatchObject({ holdingId: 1, read: { day: '2025-04-03', amount: 250 } })
  })
  it('keeps an order of days that a list in between happens to show by itself', () => {
    const [head] = ODD.split('\n')
    const memory = learnImport(NO_IMPORT_MEMORY, {
      layout: {
        list: 'trades',
        headers: JSON.stringify(head?.split(',')),
        columns: { date: 0, type: 1, name: 2, isin: 3, quantity: 4, amount: 5 },
        dayOrder: 'day-first',
      },
      guessed: false,
      symbols: {},
    })
    const clear = `${head}\n25/04/2025,Buy,Some fund,IE00BK5BQT80,2,250`
    const seen = readHistory(new FormData(), clear, 'EUR', HOLDINGS, memory ?? undefined)
    expect(seen.guessedOrder).toBe('day-first')
    expect(seen.learnt).toMatchObject({ guessed: false, layout: { dayOrder: 'day-first' } })
  })

  it('keeps the ticks of a phone app that does not know the ISIN column', () => {
    const text = 'Date,Type,Symbol,ISIN,Quantity,Amount\n2025-04-03,Buy,NVDA,US67066G1040,1,100'
    const list = read(new FormData(), text)
    const form = posted(list, {}, [0])
    form.delete('column.isin')
    const again = read(form, text)
    expect(states(again)).toEqual(['left-out'])
    expect(again.learnt.guessed).toBe(true)
  })

  it('goes by the symbol in the list when an ISIN is held on two markets', () => {
    const held = [
      holding(1, { symbol: 'VWRA.L', name: 'London' }),
      holding(2, { symbol: 'VWCE.DE', name: 'Xetra' }),
    ]
    const text = [
      'Date,Type,Symbol,ISIN,Quantity,Amount',
      '2025-04-03,Buy,VWRA.L,IE00BK5BQT80,1,100',
      '2025-04-04,Buy,VWCE.DE,IE00BK5BQT80,1,110',
    ].join('\n')
    const memory = { layouts: [], symbols: { IE00BK5BQT80: 'VWCE.DE' } }
    const list = readHistory(new FormData(), text, 'EUR', held, memory)
    expect(list.rows.map(({ holdingId }) => holdingId)).toEqual([1, 2])
    expect(readHistory(new FormData(), text, 'EUR', held).learnt.symbols).toEqual({})
  })
})

describe('holdings that a list names and the ledger does not have', () => {
  const text = [
    'Date,Type,Symbol,Quantity,Amount',
    '2025-02-14,Buy,AAPL,2,300',
    '2025-02-14,Buy,MSFT,1,400',
    '2025-03-14,Sell,MSFT,1,410',
  ].join('\n')
  const asked = (form: FormData, held: readonly HoldingDoc[]) => {
    form.set(CAN_ADD, '1')
    return readHistory(form, text, 'EUR', held)
  }
  const inAccount = (id: number, accountId: number) =>
    holding(id, { symbol: 'AAPL', name: 'Apple', accountId })

  it('offers them with what the trades leave', () => {
    const list = asked(new FormData(), [])
    expect(list.newHoldings).toMatchObject([
      { symbol: 'AAPL', kind: 'stock', quantity: 2, closedOn: null, adding: true },
      { symbol: 'MSFT', quantity: 0, closedOn: '2025-03-14', adding: true },
    ])
    expect(states(list)).toEqual(['new', 'new', 'new'])
  })

  it('does not tick one that the ledger has in two accounts', () => {
    const list = asked(new FormData(), [inAccount(1, 7), inAccount(2, 8)])
    expect(list.newHoldings).toMatchObject([
      { symbol: 'AAPL', alike: true, adding: false },
      { symbol: 'MSFT', alike: false, adding: true },
    ])
    expect(states(list)).toEqual(['no-holding', 'new', 'new'])
  })

  it('does not tick one whose ISIN the member gave to a holding before', () => {
    const coded = 'Date,Type,Symbol,ISIN,Quantity,Amount\n2025-02-14,Buy,APC,US0378331005,2,300'
    const form = new FormData()
    form.set(CAN_ADD, '1')
    const memory = { layouts: [], symbols: { US0378331005: 'AAPL' } }
    const list = readHistory(form, coded, 'EUR', [inAccount(1, 7)], memory)
    expect(list.newHoldings).toMatchObject([{ symbol: 'APC', alike: true, adding: false }])
  })

  it('adds another one where the member was shown that there is one like it', () => {
    const closed = { ...inAccount(1, 8), closedAt: '2020-01-01' }
    const form = posted(asked(new FormData(), [closed]), {
      [historyHoldingField(0)]: '',
      [newSymbolField(0)]: 'AAPL',
      account: '8',
    })
    form.append(ALIKE, '0')
    form.append(ADD, '0')
    const list = asked(form, [closed])
    expect(list.newHoldings[0]).toMatchObject({ symbol: 'AAPL', alike: true, adding: true })
  })

  it('takes one that an unfinished save added, only from the account it goes to', () => {
    const answers = { [newSymbolField(0)]: 'AAPL', [newKindField(0)]: 'stock', account: '8' }
    const again = (held: readonly HoldingDoc[]) => {
      const form = posted(asked(new FormData(), []), answers)
      form.append(ADD, '0')
      return asked(form, held)
    }
    expect(again([inAccount(1, 7)]).instruments[0]?.holdingId).toBeNull()
    expect(again([inAccount(1, 7)]).newHoldings[0]).toMatchObject({ alike: true, adding: true })
    expect(again([inAccount(1, 7), inAccount(2, 8)]).instruments[0]?.holdingId).toBe(2)
  })
  it('reports one that a save with a lost answer has added as sold', async () => {
    const list = asked(new FormData(), [])
    const sold = (day: string) =>
      holding(5, { symbol: 'MSFT', accountId: 8, closedAt: `${day}T00:00:00.000Z` })
    const problems = async (held: HoldingDoc) => {
      const fetch = (_path: string, init?: { readonly body?: unknown }) => {
        const { rows } = JSON.parse(String(init?.body)) as { readonly rows: readonly unknown[] }
        const lines = rows.map((_row, at) => ({ row: at + 1, action: 'create' }))
        return Promise.resolve(Response.json({ lines, planKey: 'key', outcomes: null }))
      }
      const cms = { fetch } as unknown as CmsReader
      const { additions } = await checkAdditions(cms, list, { account: 8, held: [held] })
      return [...additions.problems.keys()]
    }
    expect(await problems(sold('2025-03-14'))).toEqual([1])
    expect(await problems(sold('2020-01-01'))).toEqual([])
  })
})

describe('a list with the tax of a dividend in a row of its own', () => {
  const plannedOf = (rows: readonly string[], recorded: readonly LedgerTransaction[] = []) =>
    planHistory(
      read(new FormData(), ['Date;Type;Symbol;Amount;Currency', ...rows].join('\n')).rows,
      recorded,
    )
  const taxed = (...rows: readonly string[]) => plannedOf(rows).map((row) => row.read)
  const dividend = { type: 'dividend', day: '2026-03-02', quantity: null, currency: 'EUR' }

  it('takes it off the dividend of that day, and says where it went', () => {
    expect(
      taxed(
        '2026-03-02;Withholding Tax;NVDA;-0,13;EUR',
        '2026-03-02;Dividend;VWCE;0,85;EUR',
        '2026-03-02;Dividend;NVDA;0,85;EUR',
        '2026-03-02;Interest;;0,42;EUR',
        '2026-03-02;Interest Taxes;;-0,04;EUR',
      ),
    ).toEqual([
      'tax-of-income',
      { ...dividend, amount: 0.85 },
      { ...dividend, amount: 0.72, taxWithheld: 0.13 },
      { ...dividend, type: 'interest', amount: 0.38, taxWithheld: 0.04 },
      'tax-of-income',
    ])
  })

  it('joins several taxes, the largest to the payout that is large enough', () => {
    expect(
      taxed(
        '2026-03-02;Withholding Tax;NVDA;-0,10;EUR',
        '2026-03-02;Withholding Tax;NVDA;-1,50;EUR',
        '2026-03-02;Solidaritätszuschlag;NVDA;-0,05;EUR',
        '2026-03-02;Dividend;NVDA;10;EUR',
        '2026-03-02;Dividend;NVDA;1;EUR',
      ).slice(3),
    ).toMatchObject([
      { amount: 8.45, taxWithheld: 1.55 },
      { amount: 0.9, taxWithheld: 0.1 },
    ])
  })

  it('does not add again a dividend that was recorded in full, with its tax as a fee', () => {
    const rows = ['2026-03-02;Dividend;NVDA;0,85;EUR', '2026-03-02;Withholding Tax;NVDA;-0,13;EUR']
    const own = { holdingId: 2, day: '2026-03-02', quantity: null, currency: 'EUR' } as const
    const paid = entry({ ...own, id: 1, type: 'dividend', amount: 0.85 })
    const fee = entry({ ...own, id: 2, type: 'fee', amount: 0.13 })
    const net = entry({ ...own, id: 1, type: 'dividend', amount: 0.72, taxWithheld: 0.13 })
    const statesOf = (...recorded: readonly LedgerTransaction[]) =>
      plannedOf(rows, recorded).map(({ state }) => state)
    expect(statesOf(paid, fee)).toEqual(['recorded', 'recorded'])
    expect(statesOf(paid)).toEqual(['recorded', 'new'])
    expect(statesOf(fee)).toEqual(['new', 'recorded'])
    expect(statesOf(net)).toEqual(['recorded', 'tax-of-income'])
  })

  it('leaves it a fee without such a dividend, and a tax on a trade too', () => {
    expect(
      taxed(
        '2026-03-02;Dividend;NVDA;0,85;EUR',
        '2026-03-03;Withholding Tax;NVDA;-0,13;EUR',
        '2026-03-02;Transaction tax;NVDA;-0,10;EUR',
        '2026-03-02;Capital gains tax;NVDA;-0,10;EUR',
        '2026-03-02;Custody fee;NVDA;-0,10;EUR',
        '2026-03-02;Withholding Tax;NVDA;-0,90;EUR',
      ),
    ).toMatchObject([
      { amount: 0.85 },
      { type: 'fee', amount: 0.13 },
      { type: 'fee', amount: 0.1 },
      { type: 'fee', amount: 0.1 },
      { type: 'fee', amount: 0.1 },
      { type: 'fee', amount: 0.9 },
    ])
  })
})

it('keeps two funds of one name apart by their ISINs, with the rows that have none left alone', () => {
  const { instruments } = read(
    new FormData(),
    [
      'Date;Type;Name;ISIN;Quantity;Amount;Currency',
      '2026-03-02;Buy;Global fund;IE00BK5BQT80;1;10;EUR',
      '2026-03-02;Buy;Global fund;LU0392494562;1;10;EUR',
      '2026-03-02;Buy;Other fund;US67066G1040;1;10;EUR',
      '2026-03-05;Dividend;Other fund;;;1;EUR',
    ].join('\n'),
  )
  expect(instruments.map(({ rows }) => rows)).toEqual([1, 1, 2])
})

it('does not take two funds of one name for the one that is held', () => {
  const list = [
    'Date;Type;Name;ISIN;Quantity;Amount;Currency',
    '2026-03-02;Buy;Nvidia;IE00BK5BQT80;1;10;EUR',
  ]
  const ids = (...rows: readonly string[]) =>
    read(new FormData(), [...list, ...rows].join('\n')).instruments.map(
      ({ holdingId }) => holdingId,
    )
  expect(ids()).toEqual([2])
  expect(ids('2026-03-02;Buy;Nvidia;LU0392494562;1;10;EUR')).toEqual([null, null])
})
