import type { ImportAnswer } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { called, jsonOf, textOf, toolsAnswering } from './fakes/server'

const PLAN_KEY = 'a'.repeat(64)

const ROWS = [
  { symbol: 'VWCE.DE', quantity: 12 },
  { symbol: 'AAPL', quantity: 5 },
  { symbol: 'NOPE', quantity: 1 },
]

const PREVIEW: ImportAnswer = {
  planKey: PLAN_KEY,
  outcomes: null,
  lines: [
    {
      row: 1,
      name: 'VWCE.DE',
      symbol: 'VWCE.DE',
      action: 'create',
      elsewhere: [7],
      unchecked: true,
      holding: {
        name: 'VWCE.DE',
        symbol: 'VWCE.DE',
        kind: 'stock',
        quantity: 12,
        costBasis: null,
        manualValue: null,
      },
    },
    {
      row: 2,
      name: 'AAPL',
      symbol: 'AAPL',
      action: 'update',
      holdingId: 4,
      changes: { quantity: { from: 3, to: 5 } },
    },
    { row: 3, name: 'NOPE', symbol: 'NOPE', action: 'problem', problem: 'symbol' },
  ],
  notListed: [{ id: 9, name: 'Gold' }],
}

const answering = (body: unknown, status = 200) => toolsAnswering(() => ({ status, body }))

describe('import_holdings', () => {
  it('previews the rows and says that nothing is saved', async () => {
    const { cms, tools } = answering(PREVIEW)
    const answer = jsonOf(await called(tools, 'import_holdings', { accountId: 2, rows: ROWS }))

    expect(cms.calls).toHaveLength(1)
    expect(cms.calls[0]).toMatchObject({
      method: 'POST',
      path: '/api/holdings/import',
      body: { accountId: 2, rows: ROWS },
    })
    expect(answer).toMatchObject({
      saved: false,
      planKey: PLAN_KEY,
      counts: { create: 1, update: 1, unchanged: 0, problem: 1 },
      rows: [
        { row: 1, action: 'create', alsoHeldAs: [7], symbolUnconfirmed: true },
        { row: 2, action: 'update', holdingId: 4, changes: { quantity: { from: 3, to: 5 } } },
        { row: 3, action: 'problem', problem: expect.stringContaining('No quote source') },
      ],
      notListed: [{ id: 9, name: 'Gold' }],
      note: expect.stringContaining('Nothing is saved yet'),
    })
  })

  it('reports each row once saved, and the ones that were not', async () => {
    const { cms, tools } = answering({
      ...PREVIEW,
      outcomes: [
        { row: 1, holdingId: 31 },
        { row: 2, failure: 'This holding is closed.' },
      ],
    })
    const answer = jsonOf(
      await called(tools, 'import_holdings', { rows: ROWS, planKey: PLAN_KEY }),
    ) as Record<string, unknown>

    expect(cms.calls[0]?.body).toMatchObject({ planKey: PLAN_KEY })
    expect(answer['planKey']).toBeUndefined()
    expect(answer).toMatchObject({
      saved: true,
      counts: { failed: 1 },
      rows: [
        { row: 1, saved: true, holdingId: 31 },
        { row: 2, saved: false, failure: 'This holding is closed.' },
        { row: 3, action: 'problem' },
      ],
      note: expect.stringContaining('1 of 2 rows were not saved'),
    })
  })

  it('passes on that the ledger changed after the preview', async () => {
    const { tools } = answering({ errors: [{ message: 'Preview the import again.' }] }, 409)
    const result = await called(tools, 'import_holdings', { rows: ROWS, planKey: PLAN_KEY })

    expect(result.isError).toBe(true)
    expect(textOf(result)).toContain('Preview the import again.')
  })
})
