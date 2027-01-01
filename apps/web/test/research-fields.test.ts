import { lexicalFromText } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { asRecord } from '../app/lib/cms-json'
import {
  implausibleValueNote,
  NO_VALUATION,
  PROSE_KEYS,
  researchBody,
  valueHintFor,
} from '../app/lib/research-fields'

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

const bodyOf = (values: Record<string, string>, note: Record<string, unknown> | null = null) =>
  researchBody(formOf(values), {
    tags: [],
    prose: PROSE_KEYS,
    note,
    stored: NO_VALUATION,
    now: NOW,
    checklistTemplate: null,
    checklistItems: [],
  })

const intrinsicOf = (values: Record<string, string>) => asRecord(bodyOf(values)['intrinsicValue'])

describe('researchBody', () => {
  it('sends only the texts that were changed', () => {
    const note = { thesis: lexicalFromText('One.\n\n- two'), bullCase: null, bearCase: null }
    const body = bodyOf({ thesis: 'One.\r\n\r\n- two', bearCase: 'Rates.' }, note)
    expect(body).not.toHaveProperty('thesis')
    expect(body).not.toHaveProperty('bullCase')
    expect(body['bearCase']).toEqual(lexicalFromText('Rates.'))
  })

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

describe('values typed in the wrong unit', () => {
  it('reminds a London note that prices are in pounds', () => {
    expect(valueHintFor('ISF.L')).toContain('900p is 9.00 GBP')
    expect(valueHintFor('isf.l ')).toContain('pounds, not pence')
    expect(valueHintFor('ASML.AS')).not.toContain('pence')
    expect(valueHintFor(undefined)).not.toContain('pence')
  })

  it('flags a value more than twenty times the price, and names pence for pounds', () => {
    expect(implausibleValueNote(900, 10.25, 'GBP')).toContain('typed in pence')
    expect(implausibleValueNote(2100, 100, 'USD')).toContain('more than 20 times')
    expect(implausibleValueNote(2100, 100, 'USD')).not.toContain('pence')
  })

  it('stays quiet for a plausible value or a missing price', () => {
    expect(implausibleValueNote(2000, 100, 'USD')).toBeNull()
    expect(implausibleValueNote(900, null, 'GBP')).toBeNull()
    expect(implausibleValueNote(null, 10, 'GBP')).toBeNull()
  })
})
