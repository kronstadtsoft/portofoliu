import type { CollectionBeforeValidateHook } from 'payload'
import { ValidationError } from 'payload'
import type { Holding } from '../payload-types'
import type { FieldRefusal } from './refusal'

const CLEARED_MANUAL_VALUE = { amount: null, currency: null, asOf: null } as const

const NEEDS_SYMBOL = 'A price-feed holding needs a symbol.'

const CARRIES_MANUAL_VALUE =
  'A price-feed holding must not carry a manual value. Set valuation to manual to value this ' +
  'holding by hand — switching to price-feed clears the manual value by itself.'

const CARRIES_SYMBOL =
  'A manually valued holding must not carry a symbol. Set valuation to price-feed to price this ' +
  'holding from a feed — switching to manual clears the symbol by itself.'

const NEEDS_AMOUNT = 'A manually valued holding needs an amount.'

const NEEDS_CURRENCY = 'A manually valued holding needs a currency.'

const textOf = (value: unknown): string | null => {
  const text = typeof value === 'string' ? value.trim() : ''

  return text === '' ? null : text
}

const amountOf = (value: Holding['manualValue']): number | null =>
  typeof value?.amount === 'number' ? value.amount : null

const contradicts = <T extends number | string>(incoming: T | null, stored: T | null): boolean =>
  incoming !== null && incoming !== stored

const priceFeedRefusals = (
  merged: Partial<Holding>,
  originalDoc: Holding | undefined,
): readonly FieldRefusal[] => {
  const refusals: FieldRefusal[] = []

  if (contradicts(amountOf(merged.manualValue), amountOf(originalDoc?.manualValue))) {
    refusals.push({ message: CARRIES_MANUAL_VALUE, path: 'manualValue.amount' })
  }

  if (textOf(merged.symbol) === null) {
    refusals.push({ message: NEEDS_SYMBOL, path: 'symbol' })
  }

  return refusals
}

const manualRefusals = (
  merged: Partial<Holding>,
  originalDoc: Holding | undefined,
): readonly FieldRefusal[] => {
  const refusals: FieldRefusal[] = []

  if (contradicts(textOf(merged.symbol), textOf(originalDoc?.symbol))) {
    refusals.push({ message: CARRIES_SYMBOL, path: 'symbol' })
  }

  if (amountOf(merged.manualValue) === null) {
    refusals.push({ message: NEEDS_AMOUNT, path: 'manualValue.amount' })
  }

  if (textOf(merged.manualValue?.currency) === null) {
    refusals.push({ message: NEEDS_CURRENCY, path: 'manualValue.currency' })
  }

  return refusals
}

const settleValuationMode: CollectionBeforeValidateHook<Holding> = ({ data, originalDoc, req }) => {
  const merged: Partial<Holding> = { ...originalDoc, ...data }
  const { valuation } = merged

  if (valuation !== 'price-feed' && valuation !== 'manual') {
    return data
  }

  const refusals =
    valuation === 'price-feed'
      ? priceFeedRefusals(merged, originalDoc)
      : manualRefusals(merged, originalDoc)

  if (refusals.length > 0) {
    throw new ValidationError({ collection: 'holdings', errors: [...refusals], req })
  }

  if (valuation === 'price-feed') {
    const trimmedSymbol =
      data !== undefined && 'symbol' in data ? { symbol: textOf(data.symbol) } : {}
    return { ...data, ...trimmedSymbol, manualValue: { ...CLEARED_MANUAL_VALUE } }
  }

  return { ...data, symbol: null }
}

export { settleValuationMode }
