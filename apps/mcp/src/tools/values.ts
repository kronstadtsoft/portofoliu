import { CURRENCY_CODES, MAX_HOLDING_AMOUNT, MAX_HOLDING_NAME } from '@portfolio/shared'
import { z } from 'zod'

const MAX_AMOUNT = MAX_HOLDING_AMOUNT

const MAX_NAME_LENGTH = MAX_HOLDING_NAME

const MAX_SYMBOL_LENGTH = 24

const MAX_NOTE_LENGTH = 4000

const MAX_PROSE_LENGTH = 20_000

const recordId = z.number().int().positive()

const currency = z.enum(CURRENCY_CODES).describe('ISO-4217 code, e.g. EUR, USD, RON.')

const isoDate = z.union([z.iso.date(), z.iso.datetime({ offset: true })])

const asOf = isoDate
  .optional()
  .describe('Valuation date or timestamp with time zone in ISO 8601 format.')

const moneyAmount = z
  .number()
  .min(0)
  .max(MAX_AMOUNT)
  .describe('Total amount in the selected currency, zero or greater.')

const money = z.strictObject({
  amount: moneyAmount,
  currency,
  asOf,
})

export {
  asOf,
  currency,
  isoDate,
  MAX_AMOUNT,
  MAX_NAME_LENGTH,
  MAX_NOTE_LENGTH,
  MAX_PROSE_LENGTH,
  MAX_SYMBOL_LENGTH,
  money,
  moneyAmount,
  recordId,
}
