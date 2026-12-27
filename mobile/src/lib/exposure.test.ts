import { describe, expect, test } from 'bun:test'
import { exposureDraftOf, exposureSave } from './exposure'

const written = [
  { field: 'sectors', text: 'Energy 40', borrowed: true, options: null },
  { field: 'countries', text: '', borrowed: false, options: null },
] as const

describe('the sectors and countries of a holding', () => {
  const opened = exposureDraftOf(written)

  test('sends nothing when nothing changed', () => {
    expect(exposureSave(opened, opened, written)).toEqual({ ok: true, body: {} })
    expect(exposureSave(opened, null, written)).toEqual({ ok: true, body: {} })
  })

  test('sends both lists, with the lent one as it was opened', () => {
    expect(exposureSave({ sectors: 'Energy 50', countries: 'JP' }, opened, written)).toEqual({
      ok: true,
      body: { sectors: 'Energy 50', countries: 'JP', 'lent-sectors': 'Energy 40' },
    })
  })
})
