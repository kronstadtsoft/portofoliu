import { describe, expect, it } from 'vitest'
import type { Answer } from './fakes/cms'
import { written } from './fakes/cms'
import { called, jsonOf, textOf, toolsAnswering } from './fakes/server'

const EARLIER = { equities: 70, bonds: 30 }

const settingsCms =
  (stored: Record<string, unknown>): Answer =>
  ({ method, body }) =>
    method === 'PATCH' ? written({ ...stored, ...(body as object) }) : { body: stored }

const settings = { id: 4, baseCurrency: 'EUR', allocationTargets: EARLIER }

describe('set_allocation_targets', () => {
  it('replaces the whole set on the member’s own settings, and returns the earlier one', async () => {
    const { cms, tools } = toolsAnswering(settingsCms(settings))
    const result = await called(tools, 'set_allocation_targets', {
      targets: { equities: 60, cash: 40, gold: 0 },
    })

    expect(jsonOf(result)).toMatchObject({
      operation: 'updated',
      doc: { targets: { equities: 60, cash: 40 } },
      previousTargets: EARLIER,
    })
    expect(cms.calls.map(({ method, path }) => `${method} ${path}`)).toEqual([
      'GET /api/user-settings/mine',
      'PATCH /api/user-settings/4',
    ])
    expect(cms.calls[1]?.body).toEqual({ allocationTargets: { equities: 60, cash: 40 } })
  })

  it('removes the targets with null', async () => {
    const { cms, tools } = toolsAnswering(settingsCms(settings))
    const result = await called(tools, 'set_allocation_targets', { targets: null })

    expect(jsonOf(result)).toMatchObject({ doc: { targets: null }, previousTargets: EARLIER })
    expect(cms.calls[1]?.body).toEqual({ allocationTargets: null })
  })

  it('refuses shares that do not add up, and says what they add up to', async () => {
    const { cms, tools } = toolsAnswering(settingsCms(settings))

    for (const targets of [{ equities: 60, bonds: 30 }, {}]) {
      const text = textOf(await called(tools, 'set_allocation_targets', { targets }))
      expect(text).toContain('Nothing was saved')
      expect(text).toContain(targets.equities === undefined ? '0%' : '90%')
    }

    expect(cms.calls).toEqual([])
  })

  it('saves nothing for a ledger without settings', async () => {
    const { cms, tools } = toolsAnswering(settingsCms({ ...settings, id: null }))
    const result = await called(tools, 'set_allocation_targets', { targets: EARLIER })

    expect(textOf(result)).toContain('Do not try again')
    expect(cms.calls).toHaveLength(1)
  })
})
