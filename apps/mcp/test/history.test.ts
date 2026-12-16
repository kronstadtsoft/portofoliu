import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { serverWithGrant } from '../src/server'
import { fakeCms, page } from './fakes/cms'
import { called, KEY, toolsAnswering } from './fakes/server'
import {
  askedFor,
  DAY_MS,
  dayBefore,
  historyOf,
  NOW,
  series,
  snapshot,
  TODAY,
  YEAR_BACK,
} from './fakes/snapshots'

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterAll(() => {
  vi.useRealTimers()
})

describe('net_worth_history', () => {
  it('returns one point per stored day, newest first, in the account base currency', async () => {
    const history = await historyOf([
      snapshot('2026-08-08', 100_000),
      snapshot('2026-08-09', 101_500),
      snapshot('2026-08-10', 102_250),
    ])

    expect(history.baseCurrency).toBe('EUR')
    expect(history.rows.map((point) => point.value)).toEqual([102_250, 101_500, 100_000])
    expect(history.rows[0]).toEqual({
      date: '2026-08-10T00:00:00.000Z',
      value: 102_250,
      currency: 'EUR',
      unvaluedCount: 0,
      observedAt: '2026-08-10T21:40:07.000Z',
    })
    expect(history.truncated).toBe(false)
    expect(history.excludedForCurrencyChange).toBe(0)
    expect('excludedNote' in history).toBe(false)
  })

  it('defaults to a window of 365 inclusive days ending today, at midnight UTC', async () => {
    const { cms, tools } = toolsAnswering(series([]))

    await called(tools, 'net_worth_history')

    const [snapshots] = cms.calls.filter((call) => call.path === '/api/snapshots')
    const from = Date.parse(snapshots?.search.get('where[date][greater_than_equal]') ?? '')
    const to = Date.parse(snapshots?.search.get('where[date][less_than_equal]') ?? '')

    expect(snapshots?.search.get('where[date][greater_than_equal]')).toBe(YEAR_BACK)
    expect(snapshots?.search.get('where[date][less_than_equal]')).toBe(TODAY)
    expect((to - from) / DAY_MS + 1).toBe(365)
    expect(snapshots?.search.get('sort')).toBe('-date')
  })

  it('asks the CMS for the comparable rows only, so the total it reports is the real one', async () => {
    const { cms, tools } = toolsAnswering(series([]))

    await called(tools, 'net_worth_history')

    const filtered = cms.calls.filter(
      (call) => call.search.get('where[or][0][baseCurrency][equals]') === 'EUR',
    )

    expect(filtered).toHaveLength(1)
    expect(filtered[0]?.search.get('where[or][1][baseCurrency][exists]')).toBe('false')
  })

  it('reports the requested window and the window the rows actually cover', async () => {
    const history = await historyOf(
      [snapshot('2026-07-01', 90_000), snapshot('2026-08-09', 101_500)],
      { from: '2026-08-01', to: '2026-08-09T18:30:00.000Z' },
    )

    expect(history.requestedFrom).toBe('2026-08-01T00:00:00.000Z')
    expect(history.requestedTo).toBe('2026-08-09T00:00:00.000Z')
    expect(history.coveredFrom).toBe('2026-08-09T00:00:00.000Z')
    expect(history.coveredTo).toBe('2026-08-09T00:00:00.000Z')
    expect(history.rows.map((point) => point.date)).toEqual(['2026-08-09T00:00:00.000Z'])
    expect(history.total).toBe(1)
  })

  it('answers an account with no stored days at all with an empty series, not an error', async () => {
    const history = await historyOf([])

    expect(history.rows).toEqual([])
    expect(history.returned).toBe(0)
    expect(history.total).toBe(0)
    expect(history.truncated).toBe(false)
    expect(history.coveredFrom).toBeNull()
    expect(history.coveredTo).toBeNull()
    expect(history.excludedForCurrencyChange).toBe(0)
  })

  it('leaves out days recorded under a different base currency and says how many', async () => {
    const history = await historyOf([
      snapshot('2026-08-08', 480_000, 'RON'),
      snapshot('2026-08-09', 490_000, 'RON'),
      snapshot('2026-08-10', 102_250),
    ])

    expect(history.rows.map((point) => point.date)).toEqual(['2026-08-10T00:00:00.000Z'])
    expect(history.total).toBe(1)
    expect(history.truncated).toBe(false)
    expect(history.excludedForCurrencyChange).toBe(2)
    expect(history.excludedNote).toContain('different base currency')
    expect(history.excludedNote).toContain('report the change itself as a gain')
  })

  it('tells a capped series to shorten the window, not to raise the limit', async () => {
    const rows = Array.from({ length: 305 }, (_, index) => snapshot(dayBefore(index), 1000))
    const history = await historyOf(rows, { limit: 300 })

    expect(history.truncated).toBe(true)
    expect(history.returned).toBe(300)
    expect(history.note).toContain('capped')
    expect(history.note).toContain('shorter window')
    expect(history.note).not.toContain('by account')
  })

  it('counts every excluded day in the window, not only those the capped page reached', async () => {
    const recent = Array.from({ length: 305 }, (_, index) => snapshot(dayBefore(index), 1000))
    const older = Array.from({ length: 40 }, (_, index) =>
      snapshot(dayBefore(305 + index), 5000, 'RON'),
    )
    const history = await historyOf([...recent, ...older], { limit: 300 })

    expect(history.truncated).toBe(true)
    expect(history.returned).toBe(300)
    expect(history.total).toBe(305)
    expect(history.excludedForCurrencyChange).toBe(40)
    expect(history.note).toContain('Only the first 300 of 305 rows')
    expect(history.excludedNote).toContain('40 stored days')
    expect(history.coveredFrom).toBe(`${dayBefore(299)}T00:00:00.000Z`)
    expect(history.coveredTo).toBe(TODAY)
  })

  it('pins the response shape, so a caller can tell what it asked for from what it got', async () => {
    const history = await historyOf([snapshot('2026-08-09', 101_500)])
    const [point] = history.rows

    expect(Object.keys(history).sort()).toEqual(
      [
        'baseCurrency',
        'requestedFrom',
        'requestedTo',
        'coveredFrom',
        'coveredTo',
        'rows',
        'returned',
        'total',
        'truncated',
        'excludedForCurrencyChange',
      ].sort(),
    )
    expect(Object.keys(point ?? {}).sort()).toEqual(
      ['date', 'value', 'currency', 'unvaluedCount', 'observedAt'].sort(),
    )
  })

  it('offers exactly from, to and limit, and no way to reach another account', () => {
    const server = serverWithGrant(fakeCms(() => page([])).fetcher, {
      key: KEY,
      keyId: 1,
      scope: 'read',
    })
    const schema = server.toolInputSchemaJson('net_worth_history') as {
      properties?: Record<string, unknown>
    }

    expect(Object.keys(schema.properties ?? {}).sort()).toEqual(['from', 'limit', 'to'])
  })

  it('is offered to a read connection, because it reads and never writes', () => {
    const cms = fakeCms(() => page([])).fetcher
    const readOnly = serverWithGrant(cms, { key: KEY, keyId: 1, scope: 'read' })

    expect(readOnly.toolInputSchemaJson('net_worth_history')).toBeDefined()
    expect(serverWithGrant(cms, null).toolInputSchemaJson('net_worth_history')).toBeUndefined()
  })
})

describe('a window net_worth_history cannot honestly read', () => {
  it('refuses one that ends before it begins, rather than reading as no history', async () => {
    const { isError, said } = await askedFor({ from: '2026-08-10', to: '2026-08-01' })

    expect(isError).toBe(true)
    expect(said).toContain('2026-08-10')
    expect(said).toContain('2026-08-01')
    expect(said).toContain('ends before it begins')
    expect(said).not.toContain('could not be reached')
  })

  it('refuses a date it cannot read, naming the value it was given', async () => {
    const { isError, said } = await askedFor({ from: 'last-year' })

    expect(isError).toBe(true)
    expect(said).toContain('"last-year"')
    expect(said).toContain('ISO-8601')
  })

  it('rejects calendar dates that would silently roll over into another month', async () => {
    const { isError, said } = await askedFor({ to: '2026-02-31' })
    expect(isError).toBe(true)
    expect(said).toContain('2026-02-31')
  })

  it('refuses an ambiguous day rather than guessing which continent wrote it', async () => {
    const { isError, said } = await askedFor({ to: '01/08/2026' })

    expect(isError).toBe(true)
    expect(said).toContain('"01/08/2026"')
    expect(said).toContain('two different days on two continents')
  })

  it('refuses a time carrying no offset, which local runtimes read as two different instants', async () => {
    const { isError, said } = await askedFor({ from: '2026-08-01T00:00:00' })

    expect(isError).toBe(true)
    expect(said).toContain('"2026-08-01T00:00:00"')
  })

  it('spends no CMS request at all on a window it refuses', async () => {
    const { cms, tools } = toolsAnswering(series([]))

    await called(tools, 'net_worth_history', { from: 'last-year' })

    expect(cms.calls).toHaveLength(0)
  })
})
