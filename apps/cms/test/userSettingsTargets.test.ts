import { describe, expect, it } from 'vitest'
import { TARGETS_REFUSED, UserSettings } from '../src/collections/UserSettings'

const field = UserSettings.fields.find(
  (entry) => 'name' in entry && entry.name === 'allocationTargets',
) as unknown as { validate: (value: unknown) => true | string }

describe('user-settings allocationTargets', () => {
  it('takes shares that add up to the whole, and null to remove them', () => {
    expect(field.validate({ equities: 60, bonds: 40 })).toBe(true)
    expect(field.validate(null)).toBe(true)
    expect(field.validate(undefined)).toBe(true)
  })

  it('refuses anything else', () => {
    for (const value of [{}, { equities: 60 }, { liability: 100 }, 'equities', [100]]) {
      expect(field.validate(value), JSON.stringify(value)).toBe(TARGETS_REFUSED)
    }
  })
})

describe('user-settings driftEmail', () => {
  const change = (data: Record<string, unknown>) =>
    UserSettings.hooks?.beforeChange?.at(-1)?.({ data } as never)

  it('goes off with the limit, whoever removes it', () => {
    expect(change({ allocationTargets: null, driftPoints: null })).toMatchObject({
      driftEmail: false,
    })
    expect(change({ driftPoints: 5, driftEmail: true })).toMatchObject({ driftEmail: true })
    expect(change({ baseCurrency: 'EUR' })).not.toHaveProperty('driftEmail')
  })
})
