import { z } from 'zod'

// Loose on purpose: each schema names what a caller can rely on, and a row may carry more.
const row = z.looseObject({ id: z.number().int() })

const nullableNumber = z.number().nullable()

const pageOf = <T extends z.ZodType>(rows: T) =>
  z.looseObject({
    rows: z.array(rows),
    returned: z.number().int(),
    total: z.number().int(),
    truncated: z.boolean(),
    nextCursor: z.string().optional(),
    note: z.string().optional(),
  })

const rowPage = pageOf(row)

const holdingsOutput = z.looseObject({
  baseCurrency: z.string(),
  rows: z.array(row),
  returned: z.number().int(),
  total: z.number().int(),
  truncated: z.boolean(),
  nextCursor: z.string().optional(),
  note: z.string().optional(),
  lookupNote: z.string().optional(),
})

const summaryOutput = z.looseObject({
  baseCurrency: z.string(),
  asOf: z.string(),
  grossAssets: nullableNumber,
  totalLiabilities: nullableNumber,
  netWorth: nullableNumber,
  byKind: z.array(z.looseObject({ kind: z.string() })),
  issues: z.array(z.unknown()),
})

const historyOutput = z.looseObject({
  baseCurrency: z.string(),
  rows: z.array(z.looseObject({ date: z.string() })),
  total: z.number().int(),
  truncated: z.boolean(),
})

const fxOutput = z.looseObject({
  baseCurrency: z.string(),
  rows: z.array(z.looseObject({ quote: z.string() })),
  truncated: z.boolean(),
  missingQuotes: z.array(z.string()),
})

const alertsOutput = z.looseObject({ alerts: rowPage, recentEvents: rowPage })

const researchNoteOutput = z.looseObject({
  id: z.number().int(),
  company: z.string(),
  memberText: z.looseObject({
    thesis: z.string().nullable(),
    bullCase: z.string().nullable(),
    bearCase: z.string().nullable(),
  }),
})

const writeOutput = z.looseObject({
  saved: z.literal(true),
  operation: z.enum(['created', 'already-created', 'updated']),
  collection: z.string(),
  doc: row.nullable(),
  warnings: z.array(z.string()).optional(),
})

const deleteOutput = z.looseObject({
  deleted: z.literal(true),
  collection: z.string(),
  id: z.number().int(),
})

export {
  alertsOutput,
  deleteOutput,
  fxOutput,
  historyOutput,
  holdingsOutput,
  researchNoteOutput,
  rowPage,
  summaryOutput,
  writeOutput,
}
