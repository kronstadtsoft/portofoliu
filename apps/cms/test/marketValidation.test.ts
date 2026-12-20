import type { Field } from 'payload'
import { describe, expect, it } from 'vitest'
import { FxRates } from '../src/collections/FxRates'
import { Prices } from '../src/collections/Prices'
import { attempt, stored } from './fakes/holdings'

type Validator = (value: unknown) => string | true

const validatorOf = (fields: readonly Field[], name: string): Validator => {
  const field = fields.find((entry) => 'name' in entry && entry.name === name) as
    | { validate?: Validator }
    | undefined

  if (typeof field?.validate !== 'function') {
    throw new Error(`Expected validator on field ${name}`)
  }

  return field.validate
}

describe('market data positivity validation', () => {
  const validatePrice = validatorOf(Prices.fields, 'price')
  const validateSplitRatio = validatorOf(Prices.fields, 'splitRatio')
  const validateRate = validatorOf(FxRates.fields, 'rate')

  it.each([0, -0, -0.01, -100, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rejects Prices.price = %s',
    (bad) => {
      expect(validatePrice(bad)).toMatch(/greater than zero/i)
    },
  )

  it('rejects null and undefined on required Prices.price', () => {
    expect(validatePrice(null)).toMatch(/required/i)
    expect(validatePrice(undefined)).toMatch(/required/i)
  })

  it('accepts strictly positive finite Prices.price', () => {
    expect(validatePrice(0.0001)).toBe(true)
    expect(validatePrice(192.34)).toBe(true)
  })

  it.each([0, -1, -0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rejects Prices.splitRatio = %s',
    (bad) => {
      expect(validateSplitRatio(bad)).toMatch(/greater than zero/i)
    },
  )

  it('allows absent or strictly positive Prices.splitRatio', () => {
    expect(validateSplitRatio(null)).toBe(true)
    expect(validateSplitRatio(undefined)).toBe(true)
    expect(validateSplitRatio(0.5)).toBe(true)
    expect(validateSplitRatio(4)).toBe(true)
  })

  it.each([0, -0, -1.08, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rejects FxRates.rate = %s',
    (bad) => {
      expect(validateRate(bad)).toMatch(/greater than zero/i)
    },
  )

  it('rejects null and undefined on required FxRates.rate', () => {
    expect(validateRate(null)).toMatch(/required/i)
    expect(validateRate(undefined)).toMatch(/required/i)
  })

  it('accepts strictly positive finite FxRates.rate', () => {
    expect(validateRate(0.0001)).toBe(true)
    expect(validateRate(4.975)).toBe(true)
  })

  it('still accepts Holdings.manualValue.amount = 0 as a legitimate zero valuation', async () => {
    const created = await attempt({
      data: {
        name: 'Expired warrant',
        kind: 'stock',
        valuation: 'manual',
        manualValue: { amount: 0, currency: 'EUR' },
      },
    })
    const updated = await attempt({
      data: { manualValue: { amount: 0, currency: 'EUR' } },
      doc: stored(),
    })

    expect(created.refused).toBeNull()
    expect(created.row['manualValue']).toMatchObject({ amount: 0, currency: 'EUR' })
    expect(updated.refused).toBeNull()
    expect(updated.row['manualValue']).toMatchObject({ amount: 0, currency: 'EUR' })
  })
})
