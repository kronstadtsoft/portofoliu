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

  it('points at each list that it cannot read', () => {
    expect(exposureIn(form('Widgets 5', 'Japan 70\nFrance 40'))).toEqual({
      ok: false,
      failure: {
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
    expect(exposureDraft('countries', { US: 100 }, true)).toBe('United States')
    expect(exposureDraft('countries', { US: 60, JP: 6 }, false)).toBe('United States 60\nJapan 6')
  })
})
