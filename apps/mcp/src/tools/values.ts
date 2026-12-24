import { CURRENCY_CODES } from '@portfolio/shared'
import { z } from 'zod'

// Far above any real holding, and far enough below Number.MAX_VALUE that summing a ledger of
// them stays finite: one overflowing amount used to turn the whole net worth into null.
const MAX_AMOUNT = 1e13

const MAX_NAME_LENGTH = 200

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
