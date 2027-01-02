import { kindName, readKindName, symbolName } from '@portfolio/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CmsReader } from '../app/lib/cms-read.server'
import { importHistory } from '../app/lib/history-import.server'
import { importHoldings } from '../app/lib/holdings-import.server'
import {
  askedAfter,
  askedIn,
  askedValue,
  FIND_SYMBOLS,
  type FindSymbols,
  ISIN_ASKED,
  isinsToFind,
} from '../app/lib/isin-lookup'
import { symbolFinder } from '../app/lib/isin-lookup.server'

const APPLE = 'US0378331005'
const WORLD = 'IE00BK5BQT80'
const SAP = 'DE0007164600'

const listing = (symbol: string, kind: 'stock' | 'etf' = 'stock') => ({
  symbol,
  name: symbol,
  kind,
  exchange: null,
})

const answering =
  (known: Readonly<Record<string, readonly ReturnType<typeof listing>[]>>, seen: string[] = []) =>
  (isins: readonly string[]): ReturnType<FindSymbols> => {
    seen.push(...isins)
    const listings = new Map(isins.map((isin) => [isin, known[isin] ?? []] as const))
    return Promise.resolve({ listings, left: 0, stopped: null })
  }

/** An empty ledger that plans every row as a new holding. */
const cms = {
  read: () => Promise.resolve({ docs: [], hasNextPage: false }),
  fetch: (_path: string, init?: { readonly body?: unknown }) => {
    const { rows } = JSON.parse(String(init?.body ?? '{"rows":[]}'))
    return Promise.resolve(
      Response.json({
        lines: rows.map((_row: unknown, at: number) => ({ row: at + 1, action: 'create' })),
        notListed: [],
        planKey: 'key',
        outcomes: null,
      }),
    )
  },
} as unknown as CmsReader

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('isinsToFind', () => {
  it('asks once for each ISIN without a symbol that was not asked before', () => {
    const rows = [
      { isin: APPLE, symbol: '' },
      { isin: APPLE, symbol: '' },
      { isin: WORLD, symbol: 'VWCE.DE' },
      { isin: SAP, symbol: '' },
      { isin: null, symbol: '' },
    ]
    expect(isinsToFind(rows, new Map([[SAP, []]]))).toEqual([APPLE])
  })
})

describe('the search for symbols in an import of holdings', () => {
  const text = [
    'Name,ISIN,Quantity',
    `Apple,${APPLE},2`,
    `World fund,${WORLD},3`,
    `SAP,${SAP},4`,
    'Left out,FR0000120271,5',
  ].join('\n')

  const page = (over: Readonly<Record<string, string>> = {}): FormData => {
    const form = new FormData()
    const fields = {
      text,
      intent: FIND_SYMBOLS,
      account: '',
      symbolColumn: '',
      isinColumn: '1',
      kindColumn: '',
      'column.name': '0',
      'column.isin': '1',
      'column.quantity': '2',
      currency: 'EUR',
      ...over,
    }
    for (const [name, value] of Object.entries(fields)) {
      form.set(name, value)
    }
    for (const at of ['0', '1', '2']) {
      form.append('include', at)
    }
    return form
  }

  it('fills in the symbol and kind of a single listing, and asks only for the rows that are ticked', async () => {
    const seen: string[] = []
    const form = page()
    const step = await importHoldings(
      cms,
      form,
      () => undefined,
      answering(
        { [WORLD]: [listing('VWCE.DE', 'etf')], [SAP]: [listing('SAP'), listing('SAP.DE')] },
        seen,
      ),
    )
    expect(seen).toEqual([APPLE, WORLD, SAP])
    if (step.kind !== 'review') {
      throw new Error(step.kind)
    }
    expect(step.list.rows.map(({ symbol, kind }) => [symbol, kind])).toEqual([
      ['', null],
      ['VWCE.DE', 'etf'],
      ['', null],
      ['', null],
    ])
    expect(step.list.learnt.symbols).toEqual({ [WORLD]: 'VWCE.DE' })
    const asked = askedAfter(form, step.lookup)
    expect([...asked]).toEqual([
      [APPLE, []],
      [SAP, ['SAP', 'SAP.DE']],
    ])
    const next = new FormData()
    for (const entry of asked) {
      next.append(ISIN_ASKED, askedValue(entry))
    }
    expect(askedIn(next)).toEqual(asked)
  })

  it('keeps the kind the member picked and asks nothing twice', async () => {
    const seen: string[] = []
    const form = page({ [kindName(1)]: 'fund', [symbolName(0)]: 'AAPL' })
    form.append(ISIN_ASKED, SAP)
    const step = await importHoldings(
      cms,
      form,
      () => undefined,
      answering({ [WORLD]: [listing('VWCE.DE', 'etf')] }, seen),
    )
    expect(seen).toEqual([WORLD])
    expect(step.kind === 'review' && step.list.rows[1]).toMatchObject({
      symbol: 'VWCE.DE',
      kind: 'fund',
    })
  })

  it('leaves out a holding that is there without a symbol', async () => {
    const seen: string[] = []
    const holding = (id: number, name: string, account: number | null) => ({
      id,
      name,
      account,
      symbol: null,
      kind: 'fund',
      valuation: 'manual',
      quantity: 1,
    })
    const held = {
      ...cms,
      read: (path: string) =>
        Promise.resolve({
          docs: path.startsWith('/api/holdings')
            ? [holding(1, 'APPLE', null), holding(2, 'World fund', 5)]
            : [],
          hasNextPage: false,
        }),
    } as unknown as CmsReader
    await importHoldings(held, page(), () => undefined, answering({}, seen))
    expect(seen).toEqual([WORLD, SAP])
  })

  it('takes the kind from the listing when the list only gave the type of the account', async () => {
    const typed = text.replace('Quantity', 'Quantity,Type').replaceAll(/,(\d)$/gmu, ',$1,Cash')
    const form = page({
      text: typed,
      kindColumn: '3',
      'column.kind': '3',
      [kindName(1)]: 'cash',
      [readKindName(1)]: 'cash',
    })
    const step = await importHoldings(
      cms,
      form,
      () => undefined,
      answering({ [WORLD]: [listing('VWCE.DE', 'etf')] }),
    )
    expect(step.kind === 'review' && step.list.sent[1]).toMatchObject({
      symbol: 'VWCE.DE',
      kind: 'etf',
    })
  })

  it('asks nothing when the columns changed, on a plain check, or for the phone', async () => {
    const find = vi.fn(answering({}))
    const reread = await importHoldings(cms, page({ isinColumn: '' }), () => undefined, find)
    expect(reread.kind === 'review' && reread.lookup?.stopped).toBe('reread')
    await importHoldings(cms, page({ intent: 'check' }), () => undefined, find)
    await importHoldings(cms, page(), () => undefined)
    expect(find).not.toHaveBeenCalled()
  })
})

describe('the search for symbols in an import of trades', () => {
  it('fills in the holdings to add, but not one that was sold completely', async () => {
    const text = [
      'Date,Type,Name,ISIN,Quantity,Amount',
      `2025-02-14,Buy,World,${WORLD},2,200`,
      `2025-02-14,Buy,SAP,${SAP},2,200`,
      `2025-03-14,Sell,SAP,${SAP},2,210`,
    ].join('\n')
    const form = new FormData()
    for (const [name, value] of Object.entries({
      text,
      canAdd: '1',
      intent: FIND_SYMBOLS,
      readFrom: '1.0.2..3',
      'column.date': '0',
      'column.type': '1',
      'column.name': '2',
      'column.isin': '3',
      'column.quantity': '4',
      'column.amount': '5',
      'newSymbol.0': '',
      'newKind.0': 'stock',
      'newSymbol.1': '',
      'newKind.1': 'stock',
    })) {
      form.set(name, value)
    }
    for (const [name, value] of [
      ['instrument', `world ${WORLD.toLowerCase()}`],
      ['instrument', `sap ${SAP.toLowerCase()}`],
      ['add', '0'],
      ['add', '1'],
      ...['0', '1', '2'].flatMap((at) => [
        ['offered', at],
        ['include', at],
      ]),
    ] as const) {
      form.append(name ?? '', value ?? '')
    }
    const seen: string[] = []
    const step = await importHistory(
      cms,
      form,
      () => undefined,
      answering({ [WORLD]: [listing('VWCE.DE', 'etf')] }, seen),
    )
    expect(seen).toEqual([WORLD])
    expect(step.kind === 'review' && step.review.list.newHoldings).toMatchObject([
      { symbol: 'VWCE.DE', kind: 'etf', adding: true },
      { symbol: '', adding: true },
    ])
  })
})

vi.mock('../app/lib/session.server', () => ({
  requireActiveUser: () => Promise.resolve({ id: 7 }),
}))

describe('symbolFinder', () => {
  const request = new Request('https://portofoliu.test/holdings/import')

  const env = (limit: () => Promise<{ success: boolean }>) =>
    ({ SEARCH_LIMITER: { limit } }) as unknown as Env

  const codes = (count: number) => Array.from({ length: count }, (_, at) => `CODE${at}`)

  it('sends the ISINs alone, twenty at most', async () => {
    const urls: URL[] = []
    vi.stubGlobal('fetch', (input: string) => {
      urls.push(new URL(input))
      return Promise.resolve(
        Response.json({ quotes: [{ symbol: 'AAPL', quoteType: 'EQUITY', shortname: 'Apple' }] }),
      )
    })
    const find = symbolFinder(
      env(() => Promise.resolve({ success: true })),
      request,
    )
    const lookup = await find(codes(23))
    expect(urls.map((url) => url.searchParams.get('q'))).toEqual(codes(20))
    expect(lookup).toMatchObject({ left: 3, stopped: null })
    expect(lookup.listings.get('CODE0')).toMatchObject([{ symbol: 'AAPL', kind: 'stock' }])
  })

  it('stops at the limit, and when Yahoo does not answer', async () => {
    let calls = 0
    const fetched = vi.fn(() => Promise.resolve(Response.json({ quotes: [] })))
    vi.stubGlobal('fetch', fetched)
    const limited = env(() => {
      calls += 1
      return Promise.resolve({ success: calls <= 7 })
    })
    expect(await symbolFinder(limited, request)(codes(20))).toMatchObject({
      left: 13,
      stopped: 'busy',
    })
    expect(fetched).toHaveBeenCalledTimes(7)

    vi.stubGlobal('fetch', () => Promise.resolve(new Response('no', { status: 500 })))
    const open = env(() => Promise.resolve({ success: true }))
    expect(await symbolFinder(open, request)(codes(20))).toMatchObject({
      left: 20,
      stopped: 'unavailable',
    })
  })
})
