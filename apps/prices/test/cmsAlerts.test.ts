import { CMS_ORIGIN } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { alertsApi } from '../src/cmsAlerts'
import { answerFrom, SYMBOLS, twoGenerations } from './fakes/storedPrices'

const OWNER = 7

const CUTOFF = '2026-05-07T12:00:00.000Z'

interface Call {
  readonly method: string
  readonly path: string
  readonly search: URLSearchParams
}

const capture = (
  docs: readonly unknown[] | ((search: URLSearchParams) => readonly unknown[]) = [],
) => {
  const calls: Call[] = []
  const api = alertsApi((method, path) => {
    const url = new URL(`${CMS_ORIGIN}${path}`)

    calls.push({ method, path: url.pathname, search: url.searchParams })

    return typeof docs === 'function'
      ? Promise.resolve({ docs: docs(url.searchParams) })
      : Promise.resolve({ docs })
  })

  return { api, calls }
}

describe('listActiveAlerts', () => {
  it('reads only active alerts and gives each member their own', async () => {
    const { api, calls } = capture([
      { id: 1, owner: 7, rule: 'crosses-above', threshold: 10 },
      { id: 2, owner: 8, rule: 'crosses-below', threshold: 5 },
    ])
    const alerts = await api.listActiveAlerts([7, 8])

    expect(calls[0]?.path).toBe('/api/alerts')
    expect(calls[0]?.search.get('where[active][equals]')).toBe('true')
    expect(alerts.get(7)?.map((alert) => alert.id)).toEqual([1])
    expect(alerts.get(8)?.map((alert) => alert.id)).toEqual([2])
  })
})

describe('listPreviousCloses', () => {
  const closes = twoGenerations('2026-05-06T20:00:00.000Z', '2026-05-05T20:00:00.000Z')
  const fromStore = (search: URLSearchParams) => {
    const docs = answerFrom(closes, search)

    if (docs === null) {
      throw new Error('too many SQL variables')
    }

    return docs
  }

  it('reads the close before the cutoff for 120 symbols in queries of 50, 50 and 20', async () => {
    const { api, calls } = capture(fromStore)
    const previous = await api.listPreviousCloses(SYMBOLS, CUTOFF)

    expect(
      calls.map((call) => [
        call.search.get('where[symbol][in]')?.split(',').length,
        call.search.get('where[fetchedAt][less_than]'),
        call.search.get('limit'),
      ]),
    ).toEqual([
      [50, CUTOFF, '500'],
      [50, CUTOFF, '500'],
      [20, CUTOFF, '200'],
    ])
    expect(previous.size).toBe(120)
    expect(['S001', 'S050', 'S051', 'S120'].map((s) => previous.get(s)?.price)).toEqual([
      1, 50, 51, 120,
    ])
  })
})

describe('deleteAcknowledgedEvents', () => {
  it('deletes through one owner-pinned where clause', async () => {
    const { api, calls } = capture()

    await api.deleteAcknowledgedEvents(OWNER, CUTOFF)

    expect(calls[0]?.method).toBe('DELETE')
    expect(calls[0]?.path).toBe('/api/alert-events')
    expect(calls[0]?.search.get('where[owner][equals]')).toBe('7')
  })

  it('never reaches an unacknowledged event, which is the member’s unread list', async () => {
    const { api, calls } = capture()

    await api.deleteAcknowledgedEvents(OWNER, CUTOFF)

    expect(calls[0]?.search.get('where[acknowledgedAt][exists]')).toBe('true')
  })

  it('never reaches an event fired inside the retention window', async () => {
    const { api, calls } = capture()

    await api.deleteAcknowledgedEvents(OWNER, CUTOFF)

    expect(calls[0]?.search.get('where[firedAt][less_than]')).toBe(CUTOFF)
  })

  it('reports how many rows the CMS actually removed', async () => {
    const { api } = capture([{ id: 1 }, { id: 2 }, { id: 3 }])

    expect(await api.deleteAcknowledgedEvents(OWNER, CUTOFF)).toBe(3)
  })
})
