import { LIABILITY_KIND, LIABILITY_SIGN_RULE } from '@portfolio/shared'
import type { CollectionBeforeValidateHook } from 'payload'
import { ValidationError } from 'payload'
import type { Holding } from '../payload-types'
import type { FieldRefusal } from './refusal'

const NEGATIVE_MANUAL_VALUE = `A holding cannot be worth a negative amount. ${LIABILITY_SIGN_RULE}`

const NEGATIVE_COST_BASIS =
  'A cost basis cannot be negative — it is the total amount paid, not a signed adjustment. ' +
  LIABILITY_SIGN_RULE

const PRICED_LIABILITY =
  'Nothing prices a debt, so a liability is valued by hand. Set valuation to manual and ' +
  'record the outstanding balance as a positive manual value.'

const negativeAmount = (value: Holding['manualValue'] | Holding['costBasis']): boolean =>
  typeof value?.amount === 'number' && value.amount < 0

const guardLiability: CollectionBeforeValidateHook<Holding> = ({ data, originalDoc, req }) => {
  const merged: Partial<Holding> = { ...originalDoc, ...data }
  const refusals: FieldRefusal[] = []

  if (merged.kind === LIABILITY_KIND && merged.valuation === 'price-feed') {
    refusals.push({ message: PRICED_LIABILITY, path: 'valuation' })
  }

  if (negativeAmount(merged.manualValue)) {
    refusals.push({ message: NEGATIVE_MANUAL_VALUE, path: 'manualValue.amount' })
  }

  if (negativeAmount(merged.costBasis)) {
    refusals.push({ message: NEGATIVE_COST_BASIS, path: 'costBasis.amount' })
  }

  if (refusals.length > 0) {
    throw new ValidationError({ collection: 'holdings', errors: [...refusals], req })
  }

  return data
}

export { guardLiability }
