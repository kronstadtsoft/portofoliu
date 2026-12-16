import { describe, expect, it } from 'vitest'
import type { FetchLogDoc } from '../src/cmsTypes'
import { buildWeeklyReport } from '../src/report'

const WINDOW = { from: '2026-10-12T06:11:00.000Z', to: '2026-10-19T06:11:00.000Z' }

const GENERATED_AT = new Date('2026-10-19T06:11:00.000Z')

const row = (symbol: string, source: string, at: string, message: string): FetchLogDoc => ({
  symbol,
  source,
  message,
  at,
})

const ROWS: readonly FetchLogDoc[] = [
  row(
    'R2708B.RO',
    'scrape',
    '2026-10-12T18:45:20.333Z',
    'yahoo: http: yahoo answered 404 | stooq: http: stooq answered 404 | scrape: http: bvb.ro answered 525',
  ),
  row(
    'RUN cron',
    'prices',
    '2026-10-13T10:15:09.986Z',
    'the run aborted — GET /api/user-settings?depth=1&limit=200&sort=owner failed with 403: {"errors":[{"message":"You are not allowed to perform this action."}]}',
  ),
  row(
    'RUN cron',
    'prices',
    '2026-10-13T11:00:18.978Z',
    'the run aborted — The operation was aborted due to timeout',
  ),
  row(
    'R2708B.RO',
    'scrape',
    '2026-10-13T19:00:20.432Z',
    'yahoo: http: yahoo answered 404 | stooq: network: stooq did not answer within 4000 ms | scrape: http: bvb.ro answered 520',
  ),
  row(
    'R2708B.RO',
    'scrape',
    '2026-10-13T20:00:21.343Z',
    'yahoo: http: yahoo answered 404 | stooq: network: The operation was aborted due to timeout | scrape: network: The operation was aborted due to timeout',
  ),
  row(
    'FX EUR',
    'er-api',
    '2026-10-14T06:00:12.000Z',
    'frankfurter: network: frankfurter did not answer within 4000 ms | er-api: http: er-api answered 503',
  ),
  row(
    'RUN manual',
    'prices',
    '2026-10-14T09:31:40.000Z',
    'the run aborted — no active member has a readable user-settings row',
  ),
  row(
    'XAU',
    'yahoo',
    '2026-10-15T00:00:20.000Z',
    'magnitude-anomaly — 26000 USD is 6.50× the last known 4000 USD from 2026-10-14T00:00:00.000Z; the quote was rejected, so nothing was written or confirmed',
  ),
  row(
    'FX EUR/GBP',
    'er-api',
    '2026-10-15T11:45:18.641Z',
    'write rejected — The operation was aborted due to timeout',
  ),
  row(
    'FX EUR/GBP',
    'er-api',
    '2026-10-15T12:00:21.663Z',
    'write rejected — The operation was aborted due to timeout',
  ),
  row(
    'AAPL',
    'yahoo',
    '2026-10-16T09:15:02.000Z',
    'write rejected — POST /api/prices failed with 500: {"errors":[]}',
  ),
  row(
    'SNAPSHOT 2026-10-16T00:00:00.000Z',
    'prices',
    '2026-10-16T12:00:51.791Z',
    'wrote a snapshot carrying 28 unvalued holdings over a stored row carrying 0',
  ),
  row(
    'SNAPSHOT 2026-10-16T00:00:00.000Z',
    'prices',
    '2026-10-16T13:30:50.173Z',
    'wrote a snapshot carrying 28 unvalued holdings over a stored row carrying 0',
  ),
  row(
    'SNAPSHOT 2026-10-17T00:00:00.000Z',
    'prices',
    '2026-10-17T08:00:04.000Z',
    'wrote a snapshot carrying 3 unvalued holdings over a stored row carrying 1',
  ),
  row(
    'AAPL',
    'stooq',
    '2026-10-17T13:00:13.434Z',
    'yahoo: network: yahoo did not answer within 4000 ms | stooq: network: stooq did not answer within 4000 ms',
  ),
  row(
    'RUN cron',
    'prices',
    '2026-10-18T07:00:28.116Z',
    'the run aborted — The operation was aborted due to timeout (threw in gather; gather 5669 ms, quotes 0 ms, fx 0 ms, tenants 0 ms, fetch log 0 ms)',
  ),
]

const report = buildWeeklyReport(ROWS, {}, WINDOW, GENERATED_AT)

describe('buildWeeklyReport', () => {
  it('counts every failed row it was given', () => {
    expect(report.failedRows).toBe(16)
  })

  it('groups the aborted runs by trigger, stage, error and minute of the hour', () => {
    expect(report.aborts).toEqual({
      total: 4,
      byTrigger: { cron: 3, manual: 1 },
      byStage: { gather: 1, unknown: 3 },
      byError: {
        'GET /api/user-settings 403': 1,
        'no active member has a readable user-settings row': 1,
        timeout: 2,
      },
      byMinute: { ':00': 2, ':15': 1, ':31': 1 },
    })
  })

  it('splits each symbol failure into one count per source and error class', () => {
    expect(report.symbols).toEqual([
      {
        symbol: 'R2708B.RO',
        rows: 3,
        firstAt: '2026-10-12T18:45:20.333Z',
        lastAt: '2026-10-13T20:00:21.343Z',
        byDay: { '2026-10-12': 1, '2026-10-13': 2 },
        bySource: {
          scrape: { 'http 520': 1, 'http 525': 1, timeout: 1 },
          stooq: { 'http 404': 1, timeout: 2 },
          yahoo: { 'http 404': 3 },
        },
      },
      {
        symbol: 'AAPL',
        rows: 2,
        firstAt: '2026-10-16T09:15:02.000Z',
        lastAt: '2026-10-17T13:00:13.434Z',
        byDay: { '2026-10-16': 1, '2026-10-17': 1 },
        bySource: {
          stooq: { timeout: 1 },
          yahoo: { timeout: 1, 'write rejected: http 500': 1 },
        },
      },
      {
        symbol: 'XAU',
        rows: 1,
        firstAt: '2026-10-15T00:00:20.000Z',
        lastAt: '2026-10-15T00:00:20.000Z',
        byDay: { '2026-10-15': 1 },
        bySource: { yahoo: { 'magnitude-anomaly': 1 } },
      },
    ])
  })

  it('keeps the FX rows apart from the symbols, by pair and by base', () => {
    expect(report.fx).toEqual([
      {
        symbol: 'FX EUR/GBP',
        rows: 2,
        firstAt: '2026-10-15T11:45:18.641Z',
        lastAt: '2026-10-15T12:00:21.663Z',
        byDay: { '2026-10-15': 2 },
        bySource: { 'er-api': { 'write rejected: timeout': 2 } },
      },
      {
        symbol: 'FX EUR',
        rows: 1,
        firstAt: '2026-10-14T06:00:12.000Z',
        lastAt: '2026-10-14T06:00:12.000Z',
        byDay: { '2026-10-14': 1 },
        bySource: { 'er-api': { 'http 503': 1 }, frankfurter: { timeout: 1 } },
      },
    ])
  })

  it('groups the degraded snapshot rows by the day they replaced', () => {
    expect(report.snapshots).toEqual([
      {
        date: '2026-10-16',
        rows: 2,
        firstAt: '2026-10-16T12:00:51.791Z',
        lastAt: '2026-10-16T13:30:50.173Z',
        messages: {
          'wrote a snapshot carrying 28 unvalued holdings over a stored row carrying 0': 2,
        },
      },
      {
        date: '2026-10-17',
        rows: 1,
        firstAt: '2026-10-17T08:00:04.000Z',
        lastAt: '2026-10-17T08:00:04.000Z',
        messages: {
          'wrote a snapshot carrying 3 unvalued holdings over a stored row carrying 1': 1,
        },
      },
    ])
  })

  it('counts the symbol and FX rows that timed out by minute of the hour', () => {
    expect(Object.entries(report.timeoutsByMinute)).toEqual([
      [':00', 5],
      [':45', 1],
    ])
  })

  it('files a message it cannot parse as other, under the row source', () => {
    const odd = buildWeeklyReport(
      [row('VOD.L', 'yahoo', '2026-10-14T10:00:00.000Z', 'something new went wrong')],
      {},
      WINDOW,
      GENERATED_AT,
    )

    expect(odd.symbols[0]?.bySource).toEqual({ yahoo: { other: 1 } })
  })

  it('counts a source or message that shares a name with an object property', () => {
    const named = buildWeeklyReport(
      [
        row('VOD.L', 'constructor', '2026-10-14T10:00:00.000Z', 'constructor — odd'),
        row('VOD.L', 'constructor', '2026-10-14T10:15:00.000Z', 'constructor — odd'),
      ],
      {},
      WINDOW,
      GENERATED_AT,
    )

    expect(named.symbols[0]?.bySource).toEqual({ constructor: { constructor: 2 } })
  })

  it('keeps a __proto__ source and clause as ordinary keys in the stored JSON', () => {
    const named = buildWeeklyReport(
      [row('VOD.L', '__proto__', '2026-10-14T10:00:00.000Z', '__proto__ — odd')],
      {},
      WINDOW,
      GENERATED_AT,
    )

    expect(JSON.stringify(named.symbols[0]?.bySource)).toBe('{"__proto__":{"__proto__":1}}')
  })

  it('reports empty groups for a quiet week', () => {
    const quiet = buildWeeklyReport([], {}, WINDOW, GENERATED_AT)

    expect(quiet.failedRows).toBe(0)
    expect(quiet.aborts).toEqual({
      total: 0,
      byTrigger: {},
      byStage: {},
      byError: {},
      byMinute: {},
    })
    expect(quiet.symbols).toEqual([])
    expect(quiet.fx).toEqual([])
    expect(quiet.snapshots).toEqual([])
  })
})
