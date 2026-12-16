import { describe, expect, it } from 'vitest'
import { asRecord } from '../app/lib/cms-json'
import { NO_VALUATION, PROSE_KEYS, researchBody } from '../app/lib/research-fields'

const NOW = new Date('2026-08-04T12:00:00.000Z')

const formOf = (values: Record<string, string>): FormData => {
  const form = new FormData()
  form.set('company', 'ASML Holding')
  form.set('intrinsicValue.currency', 'EUR')
  for (const [key, value] of Object.entries(values)) {
    form.set(key, value)
  }
  return form
}

const bodyOf = (values: Record<string, string>) =>
  researchBody(formOf(values), {
    tags: [],
    prose: PROSE_KEYS,
    stored: NO_VALUATION,
    now: NOW,
    checklistTemplate: null,
    checklistItems: [],
  })

const intrinsicOf = (values: Record<string, string>) => asRecord(bodyOf(values)['intrinsicValue'])

describe('researchBody', () => {
  it('keeps the currency when only the scenarios carry values', () => {
    const intrinsic = intrinsicOf({
      'intrinsicValue.valuePerShare': '',
      'scenarios.0.name': 'Base',
      'scenarios.0.valuePerShare': '720',
      'scenarios.0.probabilityPct': '100',
    })

    expect(intrinsic?.['valuePerShare']).toBeNull()
    expect(intrinsic?.['currency']).toBe('EUR')
  })

  it('declares no currency when nothing is valued at all', () => {
    const intrinsic = intrinsicOf({
      'intrinsicValue.valuePerShare': '',
      'scenarios.0.name': 'Base',
      'scenarios.0.probabilityPct': '100',
    })

    expect(intrinsic?.['currency']).toBeNull()
  })

  it('keeps the currency for a point estimate with no scenarios', () => {
    expect(intrinsicOf({ 'intrinsicValue.valuePerShare': '1600' })?.['currency']).toBe('EUR')
  })
})
