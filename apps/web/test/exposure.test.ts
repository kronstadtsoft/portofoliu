import { lentName } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { exposureDraft, exposureIn, isWhole } from '../app/lib/exposure'

const form = (sectors: string, countries: string): FormData => {
  const data = new FormData()
  data.set('sectors', sectors)
  data.set('countries', countries)
  return data
}

describe('the sectors and countries form', () => {
  it('reads both lists, and an empty one as not known', () => {
    expect(exposureIn(form('Technology 25,3\nEnergy 4', ''))).toEqual({
      ok: true,
      value: { sectors: { technology: 25.3, energy: 4 }, countries: null },
    })
  })

  it('leaves a lent list with its lender until it says something else', () => {
    const lent = (countries: string): FormData => {
      const data = form('Energy 4', countries)
      data.set(lentName('countries'), 'Japan 90')
      return data
    }
    expect(exposureIn(lent('Japan 90%'))).toEqual({ ok: true, value: { sectors: { energy: 4 } } })
    expect(exposureIn(lent('Japan 80'))).toEqual({
      ok: true,
      value: { sectors: { energy: 4 }, countries: { JP: 80 } },
    })
    expect(exposureIn(lent(''))).toMatchObject({
      ok: false,
      failure: { fields: { countries: expect.stringContaining('Clear it there') } },
    })
  })

  it('points at each list that it cannot read', () => {
    expect(exposureIn(form('Widgets 5', 'Japan 70\nFrance 40'))).toEqual({
      ok: false,
      failure: {
        // For a reader with its own words, which shows one refusal at a time.
        code: 'exposure-name',
        about: 'Widgets 5',
        message: null,
        fields: {
          sectors: 'No sector is known by the name in “Widgets 5”.',
          countries: 'These add up to 110%, which is more than the whole.',
        },
      },
    })
  })

  it('offers a pick from a list only for what one pick can say', () => {
    expect(isWhole(null)).toBe(true)
    expect(isWhole({ US: 100 })).toBe(true)
    expect(isWhole({ US: 60 })).toBe(false)
    expect(exposureDraft('countries', { US: 100 }, true)).toBe('US')
    expect(exposureDraft('countries', { US: 60, JP: 6 }, false)).toBe('United States 60\nJapan 6')
  })
})
