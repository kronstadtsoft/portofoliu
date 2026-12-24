import { lexicalFromText } from '@portfolio/shared'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { type Answer, page, written } from './fakes/cms'
import { called, jsonOf, textOf, toolsAnswering } from './fakes/server'

const NOW = '2026-08-07T09:00:00.000Z'

const STAMP = '2026-08-01T10:00:00.000Z'

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterAll(() => {
  vi.useRealTimers()
})

const FIRST = { id: 'u1', date: '2026-07-01T00:00:00.000Z', note: 'Opened.', priceAtUpdate: 600 }

const MOAT = { id: 'c1', key: 'moat', label: 'Moat', checked: false, note: 'Old evidence' }

const DEBT = { id: 'c2', key: 'debt', label: 'Low debt', checked: true, note: 'Net cash' }

const note = {
  id: 9,
  company: 'ASML',
  updatedAt: STAMP,
  updates: [FIRST],
  checklistItems: [MOAT, DEBT],
}

const noteCms =
  (stored: Record<string, unknown> = note): Answer =>
  ({ method }) =>
    method === 'PATCH' ? written(stored) : { body: stored }

const writes = (calls: readonly { method: string }[]) =>
  calls.filter(({ method }) => method !== 'GET')

describe('log_research_update', () => {
  const beat = { id: 9, note: 'Orders beat.', date: '2026-08-07' }

  it('adds an entry behind the stored ones, over the version it read', async () => {
    const { cms, tools } = toolsAnswering(noteCms())
    const result = await called(tools, 'log_research_update', { ...beat, note: ' Orders beat. ' })

    expect(jsonOf(result)).toMatchObject({ operation: 'updated', doc: { id: 9, updateCount: 2 } })
    expect(writes(cms.calls)).toEqual([
      expect.objectContaining({
        path: '/api/research/9',
        editedFrom: STAMP,
        body: {
          updates: [
            FIRST,
            { date: '2026-08-07T00:00:00.000Z', note: 'Orders beat.', priceAtUpdate: null },
          ],
        },
      }),
    ])
  })

  it('adds nothing when the same day already says the same', async () => {
    const { cms, tools } = toolsAnswering(noteCms())
    const result = await called(tools, 'log_research_update', {
      id: 9,
      note: 'Opened.',
      date: '2026-07-01',
    })

    expect(jsonOf(result)).toMatchObject({ operation: 'already-created', doc: { updateCount: 1 } })
    expect(writes(cms.calls)).toEqual([])
  })

  it('sets a price that a repeated entry brings with it', async () => {
    const { cms, tools } = toolsAnswering(noteCms())
    const result = await called(tools, 'log_research_update', {
      id: 9,
      note: 'Opened.',
      date: '2026-07-01',
      priceAtUpdate: 610,
    })

    expect(jsonOf(result)).toMatchObject({ operation: 'updated', doc: { updateCount: 1 } })
    expect(writes(cms.calls)).toEqual([
      expect.objectContaining({ body: { updates: [{ ...FIRST, priceAtUpdate: 610 }] } }),
    ])
  })

  it('refuses when the note changed after it was read', async () => {
    const { tools } = toolsAnswering(({ method }) =>
      method === 'PATCH' ? { status: 409, body: {} } : { body: note },
    )
    const result = await called(tools, 'log_research_update', beat)

    expect(result.isError).toBe(true)
    expect(textOf(result)).toContain('changed after it was read')
  })

  it('refuses a full log before writing', async () => {
    const full = { ...note, updates: Array.from({ length: 100 }, () => FIRST) }
    const { cms, tools } = toolsAnswering(noteCms(full))
    const result = await called(tools, 'log_research_update', { ...beat, note: 'One more.' })

    expect(textOf(result)).toContain('already holds 100 updates')
    expect(writes(cms.calls)).toEqual([])
  })
})

describe('answer_checklist', () => {
  it('changes the named item and sends every other one back as it was', async () => {
    const { cms, tools } = toolsAnswering(noteCms())
    await called(tools, 'answer_checklist', { id: 9, items: [{ key: 'moat', checked: true }] })

    expect(writes(cms.calls)).toEqual([
      expect.objectContaining({
        editedFrom: STAMP,
        body: { checklistItems: [{ ...MOAT, checked: true }, DEBT] },
      }),
    ])
  })

  it('saves nothing when every answer is already the stored one', async () => {
    const { cms, tools } = toolsAnswering(noteCms())
    const items = [{ key: 'debt', checked: true }]
    const result = await called(tools, 'answer_checklist', { id: 9, items })

    expect(jsonOf(result)).toMatchObject({ doc: { checkedCount: 1, itemCount: 2 } })
    expect(writes(cms.calls)).toEqual([])
  })

  it.each([
    [[{ key: 'growth', checked: true }], 'no checklist item growth'],
    [
      [
        { key: 'moat', checked: true },
        { key: 'moat', checked: false },
      ],
      'more than once',
    ],
  ])('refuses %j without writing', async (items, words) => {
    const { cms, tools } = toolsAnswering(noteCms())
    const result = await called(tools, 'answer_checklist', { id: 9, items })

    expect(textOf(result)).toContain(words)
    expect(writes(cms.calls)).toEqual([])
  })

  it('has its keys in get_research_note', async () => {
    const { tools } = toolsAnswering(noteCms())
    const result = await called(tools, 'get_research_note', { id: 9 })

    expect(jsonOf(result)).toMatchObject({ checklist: [{ key: 'moat' }, { key: 'debt' }] })
  })
})

describe('get_methodology', () => {
  it('reads only the current one, as the member’s text', async () => {
    const { cms, tools } = toolsAnswering(() =>
      page([{ id: 3, title: 'Rules', body: lexicalFromText('Never average down.') }]),
    )
    const result = await called(tools, 'get_methodology')

    expect(jsonOf(result)).toMatchObject({
      methodology: { id: 3, title: 'Rules', memberText: 'Never average down.' },
    })
    expect(cms.calls[0]?.search.get('where[status][equals]')).toBe('current')
  })

  it('says so when none is current', async () => {
    const { tools } = toolsAnswering(() => page([]))

    expect(jsonOf(await called(tools, 'get_methodology'))).toMatchObject({
      methodology: null,
      note: expect.stringContaining('No methodology is marked current'),
    })
  })
})

describe('upsert_calendar_event', () => {
  const stored = { id: 50, title: 'Review', date: '2026-09-01T00:00:00.000Z', type: 'checkpoint' }
  const event = { title: 'Review', date: '2026-09-01', type: 'checkpoint' }

  it('creates a whole-day event linked to its subject', async () => {
    const { cms, tools } = toolsAnswering(({ method }) =>
      method === 'POST' ? written(stored) : page([]),
    )
    const result = await called(tools, 'upsert_calendar_event', { ...event, researchId: 9 })

    expect(jsonOf(result)).toMatchObject({ operation: 'created', doc: { id: 50 } })
    expect(writes(cms.calls)).toEqual([
      expect.objectContaining({
        method: 'POST',
        path: '/api/events',
        body: { ...event, date: '2026-09-01T00:00:00.000Z', holding: null, research: 9 },
      }),
    ])
  })

  it('returns the event a first attempt made when the request id repeats', async () => {
    const { cms, tools } = toolsAnswering(() => page([stored]))
    const result = await called(tools, 'upsert_calendar_event', {
      ...event,
      requestId: 'review-01',
    })

    expect(jsonOf(result)).toMatchObject({ operation: 'already-created', doc: { id: 50 } })
    expect(writes(cms.calls)).toEqual([])
  })

  it('updates only what it is given, and can detach a holding', async () => {
    const { cms, tools } = toolsAnswering(() => written(stored))
    await called(tools, 'upsert_calendar_event', { id: 50, done: true, holdingId: null })

    expect(cms.calls).toEqual([
      expect.objectContaining({
        method: 'PATCH',
        path: '/api/events/50',
        body: { done: true, holding: null },
      }),
    ])
  })

  it('lets go of the holding when it names a note', async () => {
    const { cms, tools } = toolsAnswering(() => written(stored))
    await called(tools, 'upsert_calendar_event', { id: 50, researchId: 9 })

    expect(cms.calls[0]?.body).toEqual({ holding: null, research: 9 })
  })

  it('refuses two subjects without writing', async () => {
    const { cms, tools } = toolsAnswering(() => written(stored))
    const both = { ...event, holdingId: 1, researchId: 9 }

    expect(textOf(await called(tools, 'upsert_calendar_event', both))).toContain('not both')
    expect(cms.calls).toEqual([])
  })
})

describe('the gain in list_holdings', () => {
  const holding = {
    id: 1,
    name: 'House',
    kind: 'real-estate',
    valuation: 'manual',
    quantity: 1,
    manualValue: { amount: 120_000, currency: 'EUR', asOf: NOW },
    costBasis: { amount: 100_000, currency: 'EUR' },
  }

  const gainFor = async (row: Record<string, unknown>) => {
    const { tools } = toolsAnswering(({ path }) => {
      if (path === '/api/user-settings/mine') {
        return {
          body: {
            baseCurrency: 'EUR',
            priceStaleAfterMinutes: 120,
            fxStaleAfterHours: 36,
            manualValueStaleAfterDays: 180,
          },
        }
      }

      return path === '/api/holdings' ? page([row]) : { body: { prices: [], fxRates: [] } }
    })
    const answer = jsonOf(await called(tools, 'list_holdings')) as { rows: { gain?: unknown }[] }

    return answer.rows[0]?.gain
  }

  it('is value less cost, in the currency of the cost', async () => {
    expect(await gainFor(holding)).toEqual({ amount: 20_000, currency: 'EUR', pct: 20 })
  })

  it.each([
    ['the cost is in a third currency', { costBasis: { amount: 100_000, currency: 'USD' } }],
    ['no cost is recorded', { costBasis: null }],
    ['it is a debt', { kind: 'liability' }],
  ])('is left out when %s', async (_why, change) => {
    expect(await gainFor({ ...holding, ...change })).toBeUndefined()
  })
})
