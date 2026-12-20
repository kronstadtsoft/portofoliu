import { CMS_ORIGIN, MARKET_LATEST_PATH } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { alertsApi } from '../src/cmsAlerts'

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
  it('reads the newest close before the cutoff through the market endpoint', async () => {
    const calls: Call[] = []
    const api = alertsApi((method, path) => {
      const url = new URL(`${CMS_ORIGIN}${path}`)

      calls.push({ method, path: url.pathname, search: url.searchParams })

      return Promise.resolve({
        prices: [
          {
            id: 4,
            symbol: 'AAPL',
            price: 301,
            currency: 'USD',
            source: 'yahoo',
            fetchedAt: '2026-05-06T20:00:00.000Z',
            checkedAt: '2026-05-06T21:00:00.000Z',
          },
        ],
        fxRates: [],
      })
    })
    const previous = await api.listPreviousCloses(['AAPL', 'SNN.RO'], CUTOFF)

    expect(calls).toHaveLength(1)
    expect(calls[0]?.path).toBe(MARKET_LATEST_PATH)
    expect(calls[0]?.search.get('symbols')).toBe('AAPL,SNN.RO')
    expect(calls[0]?.search.get('before')).toBe(CUTOFF)
    expect(previous.get('AAPL')?.price).toBe(301)
    expect(previous.has('SNN.RO')).toBe(false)
  })

  it('skips malformed close rows without losing healthy closes for other symbols', async () => {
    const api = alertsApi(() =>
      Promise.resolve({
        prices: [
          {
            id: 4,
            symbol: 'AAPL',
            price: 301,
            currency: 'USD',
            source: 'yahoo',
            fetchedAt: '2026-05-06T20:00:00.000Z',
            checkedAt: '2026-05-06T21:00:00.000Z',
          },
          {
            id: 5,
            symbol: 'BROKEN',
            price: 0,
            currency: 'USD',
            source: 'yahoo',
            fetchedAt: '2026-05-06T20:00:00.000Z',
            checkedAt: '2026-05-06T21:00:00.000Z',
          },
        ],
        fxRates: [],
      }),
    )

    const previous = await api.listPreviousCloses(['AAPL', 'BROKEN'], CUTOFF)

    expect(previous.get('AAPL')?.price).toBe(301)
    expect(previous.has('BROKEN')).toBe(false)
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
