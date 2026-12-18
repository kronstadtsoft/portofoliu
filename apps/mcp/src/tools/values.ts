import { CURRENCY_CODES } from '@portfolio/shared'
import { z } from 'zod'

// Far above any real holding, and far enough below Number.MAX_VALUE that summing a ledger of
// them stays finite: one overflowing amount used to turn the whole net worth into null.
const MAX_AMOUNT = 1e13

const currency = z.enum(CURRENCY_CODES).describe('ISO-4217 code, e.g. EUR, USD, RON.')

const isoDate = z.union([z.iso.date(), z.iso.datetime({ offset: true })])

const asOf = isoDate
  .optional()
  .describe('Valuation date or timestamp with time zone in ISO 8601 format.')

const money = z.strictObject({
  amount: z
    .number()
    .min(0)
    .max(MAX_AMOUNT)
    .describe('Total amount in the selected currency, zero or greater.'),
  currency,
  asOf,
})

export { asOf, currency, isoDate, MAX_AMOUNT, money }
