import { describe, expect, it } from 'vitest'
import { ECHOED_FIELD } from '../app/lib/decimal'
import {
  defaultAccountFor,
  HELD_DIRECTLY,
  holdingBody,
  QUANTITY_REQUIRED,
  readForm,
} from '../app/lib/ledger-fields'
import type { AccountOption } from '../app/lib/select-options'

const accountOf = (value: string, archived: boolean): AccountOption => ({
  value,
  label: archived ? `Account ${value} (archived)` : `Account ${value}`,
  archived,
})

const ACCOUNTS = [accountOf('7', false), accountOf('9', false)]

const ONE_ARCHIVED = [accountOf('7', true), accountOf('9', false)]

const ALL_ARCHIVED = [accountOf('7', true), accountOf('9', true)]

const NO_MANUAL = { amount: null, asOf: null }

const NOW = new Date('2026-08-04T09:00:00.000Z')

const formOf = (values: Record<string, string>): FormData => {
  const form = new FormData()
  for (const [key, value] of Object.entries(values)) {
    form.set(key, value)
  }
  return form
}

describe('defaultAccountFor', () => {
  it('defaults real estate and gold to held directly', () => {
    expect(defaultAccountFor('real-estate', ACCOUNTS)).toBe(HELD_DIRECTLY)
    expect(defaultAccountFor('gold', ACCOUNTS)).toBe(HELD_DIRECTLY)
  })

  it('defaults every other kind to the first account', () => {
    expect(defaultAccountFor('stock', ACCOUNTS)).toBe('7')
    expect(defaultAccountFor('cash', ACCOUNTS)).toBe('7')
    expect(defaultAccountFor('nonsense', ACCOUNTS)).toBe('7')
  })

  it('skips archived accounts when it defaults', () => {
    expect(defaultAccountFor('stock', ONE_ARCHIVED)).toBe('9')
    expect(defaultAccountFor('cash', ONE_ARCHIVED)).toBe('9')
  })

  it('falls back to held directly when every account is archived', () => {
    expect(defaultAccountFor('stock', ALL_ARCHIVED)).toBe(HELD_DIRECTLY)
    expect(defaultAccountFor('real-estate', ALL_ARCHIVED)).toBe(HELD_DIRECTLY)
  })

  it('falls back to held directly when the tenant has no accounts at all', () => {
    expect(defaultAccountFor('stock', [])).toBe(HELD_DIRECTLY)
    expect(defaultAccountFor('real-estate', [])).toBe(HELD_DIRECTLY)
  })
})

describe('holdingBody account handling', () => {
  it('sends an explicit null when the picker is on held directly', () => {
    const body = holdingBody(
      formOf({
        name: 'Apartment',
        account: HELD_DIRECTLY,
        kind: 'real-estate',
        valuation: 'manual',
        'manualValue.amount': '120000',
        'manualValue.currency': 'EUR',
      }),
      NO_MANUAL,
      NOW,
    )
    expect(body['account']).toBeNull()
  })

  it('sends the numeric id when a real account is picked', () => {
    const body = holdingBody(
      formOf({
        name: 'ASML',
        account: '9',
        kind: 'stock',
        valuation: 'price-feed',
        symbol: 'ASML.AS',
        feedQuantity: '4',
      }),
      NO_MANUAL,
      NOW,
    )
    expect(body['account']).toBe(9)
  })

  it('sends null when the account field is missing from the form entirely', () => {
    const body = holdingBody(
      formOf({ name: 'Gold bar', kind: 'gold', valuation: 'manual', 'manualValue.amount': '900' }),
      NO_MANUAL,
      NOW,
    )
    expect(body['account']).toBeNull()
  })
})

describe('holdingBody lifecycle handling', () => {
  it('sends the lifecycle the form picked', () => {
    const body = holdingBody(
      formOf({
        name: 'Xtract One',
        kind: 'stock',
        valuation: 'price-feed',
        lifecycle: 'delisted',
        symbol: 'XLM.L',
        feedQuantity: '29743',
      }),
      NO_MANUAL,
      NOW,
    )
    expect(body['lifecycle']).toBe('delisted')
    expect(body['symbol']).toBe('XLM.L')
  })

  it('falls back to active when the form says nothing, or says nonsense', () => {
    const missing = holdingBody(
      formOf({ name: 'Gold bar', kind: 'gold', valuation: 'manual', 'manualValue.amount': '900' }),
      NO_MANUAL,
      NOW,
    )
    const bogus = holdingBody(
      formOf({ name: 'Gold bar', kind: 'gold', valuation: 'manual', lifecycle: 'zombie' }),
      NO_MANUAL,
      NOW,
    )
    expect(missing['lifecycle']).toBe('active')
    expect(bogus['lifecycle']).toBe('active')
  })

  it('keeps the terminal manual value and the delisted state on the same body', () => {
    const body = holdingBody(
      formOf({
        name: 'Xtract One',
        kind: 'stock',
        valuation: 'manual',
        lifecycle: 'delisted',
        'manualValue.amount': '0',
        'manualValue.currency': 'EUR',
        manualQuantity: '29743',
      }),
      NO_MANUAL,
      NOW,
    )
    expect(body['lifecycle']).toBe('delisted')
    expect(body['symbol']).toBeNull()
    expect(body['quantity']).toBe(29_743)
    expect(body['manualValue']).toMatchObject({ amount: 0, currency: 'EUR' })
  })
})

describe('holdingBody never turns an unreadable or missing number into a default', () => {
  const priced = (quantity: string) =>
    formOf({
      name: 'AAPL',
      account: '',
      kind: 'stock',
      valuation: 'price-feed',
      symbol: 'AAPL',
      feedQuantity: quantity,
    })

  it('refuses a priced holding with no quantity, against the quantity field', () => {
    expect(readForm(() => holdingBody(priced(''), NO_MANUAL, NOW))).toEqual({
      ok: false,
      failure: { message: null, fields: { quantity: QUANTITY_REQUIRED } },
    })
  })

  it('refuses an unreadable quantity instead of saving 1', () => {
    const read = readForm(() => holdingBody(priced('1 000 shares'), NO_MANUAL, NOW))
    expect(read.ok).toBe(false)
    expect(read.ok ? null : Object.keys(read.failure.fields)).toEqual(['quantity'])
  })

  it.each([
    ['1.234,56', 1234.56],
    ['1 234,56', 1234.56],
    ['1,5', 1.5],
    ['0.00012345', 0.000_123_45],
  ])('reads a typed quantity of %j as %d', (typed, expected) => {
    const read = readForm(() => holdingBody(priced(typed), NO_MANUAL, NOW))
    expect(read.ok ? read.value['quantity'] : null).toBe(expected)
  })

  it('refuses an unreadable value typed by hand, against the amount field', () => {
    const form = formOf({
      name: 'Flat',
      kind: 'real-estate',
      valuation: 'manual',
      'manualValue.amount': '150k',
      'manualValue.currency': 'EUR',
    })
    const read = readForm(() => holdingBody(form, NO_MANUAL, NOW))
    expect(read.ok ? null : Object.keys(read.failure.fields)).toEqual(['manualValue.amount'])
  })

  it('still leaves a blank quantity at 1 for something valued as a whole', () => {
    const form = formOf({
      name: 'Flat',
      kind: 'real-estate',
      valuation: 'manual',
      'manualValue.amount': '150000',
      'manualValue.currency': 'EUR',
    })
    const read = readForm(() => holdingBody(form, NO_MANUAL, NOW))
    expect(read.ok ? read.value['quantity'] : null).toBe(1)
  })
})

describe('an amount that reads two ways', () => {
  const flat = (amount: string, echoed: boolean): FormData => {
    const form = formOf({
      name: 'Flat',
      kind: 'real-estate',
      valuation: 'manual',
      'manualValue.amount': amount,
      'manualValue.currency': 'EUR',
    })
    if (echoed) {
      form.append(ECHOED_FIELD, 'manualValue.amount')
    }
    return form
  }
  const amountOf = (form: FormData): unknown => {
    const read = readForm(() => holdingBody(form, NO_MANUAL, NOW))
    return read.ok ? read.value['manualValue'] : read.failure
  }

  it('is refused when the field never showed how it was read', () => {
    for (const amount of ['150.000', '2,500']) {
      const read = readForm(() => holdingBody(flat(amount, false), NO_MANUAL, NOW))
      expect(read.ok).toBe(false)
      expect(JSON.stringify(read.ok ? null : read.failure)).toContain('reads one way only')
    }
  })

  it('is saved as shown once the field has shown its reading', () => {
    expect(amountOf(flat('150.000', true))).toMatchObject({ amount: 150 })
    expect(amountOf(flat('2,500', true))).toMatchObject({ amount: 2500 })
  })

  it('needs no reading when it can only mean one thing', () => {
    expect(amountOf(flat('150000', false))).toMatchObject({ amount: 150_000 })
    expect(amountOf(flat('1.234,56', false))).toMatchObject({ amount: 1234.56 })
  })
})
