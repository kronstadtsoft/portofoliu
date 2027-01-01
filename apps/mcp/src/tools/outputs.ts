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

const holdingsOutput = pageOf(row).extend({
  baseCurrency: z.string(),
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

const mover = z.looseObject({ name: z.string(), amount: z.number(), changePct: z.number() })

const changeOutput = z.looseObject({
  baseCurrency: z.string(),
  firstDay: z.string(),
  lastDay: z.string(),
  change: z
    .looseObject({
      from: z.number(),
      to: z.number(),
      changePct: nullableNumber,
      market: z.number(),
      traded: z.number(),
      revalued: z.number(),
    })
    .nullable(),
  roseMost: z.array(mover).optional(),
  fellMost: z.array(mover).optional(),
  notCompared: z.array(z.string()).optional(),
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

const methodologyOutput = z.looseObject({
  methodology: z
    .looseObject({ id: z.number().int(), memberText: z.string().nullable() })
    .nullable(),
  note: z.string().optional(),
})

const rateBasis = z.enum(['money-weighted-per-year', 'total-since-first-transaction'])

const returnOutput = z.looseObject({
  holdingId: z.number().int(),
  name: z.string(),
  transactions: z.number().int(),
  return: z
    .looseObject({
      currency: z.string(),
      invested: z.number(),
      total: z.number(),
      ratePct: nullableNumber,
      rateBasis,
      since: z.string(),
    })
    .nullable(),
  sameMoneyInIndex: z
    .array(z.looseObject({ name: z.string(), total: z.number(), ratePct: nullableNumber }))
    .optional(),
  note: z.string().optional(),
})

const portfolioReturnOutput = z.looseObject({
  currency: z.string(),
  return: z
    .looseObject({
      invested: z.number(),
      value: z.number(),
      total: z.number(),
      ratePct: nullableNumber,
      rateBasis,
      since: z.string(),
    })
    .nullable(),
  holdings: z.array(
    z.looseObject({
      holdingId: z.number().int(),
      name: z.string(),
      total: z.number(),
      ratePct: nullableNumber,
      rateBasis,
    }),
  ),
  holdingsCounted: z.number().int(),
  staleHoldings: z.number().int(),
  notCounted: z.array(
    z.looseObject({ holdingId: z.number().int(), name: z.string(), reason: z.string() }),
  ),
  holdingsNotCounted: z.number().int(),
  reasons: z.record(z.string(), z.string()),
  sameMoneyInIndex: z.array(
    z.looseObject({ name: z.string(), total: z.number(), ratePct: nullableNumber }),
  ),
  timeWeighted: z
    .looseObject({
      holdingsCounted: z.number().int(),
      until: z.string().nullable(),
      withoutDailyPrices: z.array(z.looseObject({ holdingId: z.number().int(), name: z.string() })),
      periods: z.array(
        z.looseObject({
          period: z.string(),
          since: z.string(),
          totalPct: z.number(),
          perYearPct: nullableNumber,
          indexes: z.array(
            z.looseObject({ name: z.string(), totalPct: z.number(), perYearPct: nullableNumber }),
          ),
        }),
      ),
    })
    .nullable(),
})

const exposureSide = z.looseObject({
  parts: z.array(
    z.looseObject({ key: z.string(), name: z.string(), value: z.number(), sharePct: z.number() }),
  ),
  unknown: z.looseObject({ value: z.number(), sharePct: z.number() }),
})

const exposureOutput = z.looseObject({
  baseCurrency: z.string(),
  total: z.number(),
  sectors: exposureSide,
  countries: exposureSide,
  notDescribed: z.array(
    z.looseObject({
      holdingId: z.number().int(),
      name: z.string(),
      value: z.number(),
      lacks: z.array(z.string()),
    }),
  ),
  holdingsNotDescribed: z.number().int(),
  holdingsWithoutValue: z.number().int(),
  companies: z.array(
    z.looseObject({
      name: z.string(),
      value: z.number(),
      sharePct: z.number(),
      ownedDirectly: z.number(),
      holdingIds: z.array(z.number().int()),
    }),
  ),
  companiesCounted: z.number().int(),
  fundOverlaps: z.array(
    z.looseObject({
      holdingIds: z.array(z.number().int()),
      sharePct: z.number(),
      companiesInBoth: z.number().int(),
    }),
  ),
  fundsWithoutCompanies: z.array(z.looseObject({ holdingId: z.number().int(), name: z.string() })),
})

const dividendsOutput = z.looseObject({
  dividends: z.array(
    z.looseObject({
      holdingId: z.number().int(),
      name: z.string(),
      exDividendDay: z.string(),
      units: z.number().nullable(),
      perUnit: z.number().nullable(),
      amountBeforeTax: z.number().nullable(),
      currency: z.string(),
    }),
  ),
  total: z.number().int(),
})

const writeOutput = z.looseObject({
  saved: z.literal(true),
  operation: z.enum(['created', 'already-created', 'updated']),
  collection: z.string(),
  doc: row.nullable(),
  warnings: z.array(z.string()).optional(),
})

const importOutput = z.looseObject({
  saved: z.boolean(),
  planKey: z.string().optional(),
  counts: z.looseObject({
    create: z.number().int(),
    update: z.number().int(),
    unchanged: z.number().int(),
    problem: z.number().int(),
  }),
  rows: z.array(
    z.looseObject({
      row: z.number().int(),
      action: z.enum(['create', 'update', 'unchanged', 'problem']),
    }),
  ),
  notListed: z.array(row),
  note: z.string(),
})

const importTransactionsOutput = z.looseObject({
  saved: z.boolean(),
  planKey: z.string().optional(),
  counts: z.looseObject({
    new: z.number().int(),
    alreadyRecorded: z.number().int(),
    problem: z.number().int(),
  }),
  holdings: z
    .array(
      z.looseObject({
        holdingId: z.number().int(),
        newTransactions: z.number().int(),
        returnKnown: z.boolean(),
      }),
    )
    .optional(),
  alreadyRecordedRows: z.array(z.number().int()),
  problems: z.array(z.looseObject({ row: z.number().int(), problem: z.string() })),
  failures: z.array(z.looseObject({ row: z.number().int(), failure: z.string() })).optional(),
  note: z.string(),
})

const deleteOutput = z.looseObject({
  deleted: z.literal(true),
  collection: z.string(),
  id: z.number().int(),
})

const expectedIncomeOutput = z.looseObject({
  currency: z.string(),
  total: z.number(),
  yieldPct: nullableNumber,
  yieldOnCostPct: nullableNumber,
  months: z.array(z.looseObject({ month: z.string(), amount: z.number() })),
  dividends: z.array(
    z.looseObject({
      holdingId: z.number().int(),
      name: z.string(),
      day: z.string(),
      amount: z.number(),
    }),
  ),
  dividendsCounted: z.number().int(),
  holdings: z.array(
    z.looseObject({
      holdingId: z.number().int(),
      name: z.string(),
      basis: z.enum(['dividends', 'recorded']),
      payments: nullableNumber,
      perUnit: nullableNumber,
      currency: z.string().nullable(),
      amount: z.number(),
      yieldPct: nullableNumber,
      yieldOnCostPct: nullableNumber,
    }),
  ),
  holdingsCounted: z.number().int(),
  unknown: z.array(z.looseObject({ holdingId: z.number().int(), name: z.string() })),
  holdingsUnknown: z.number().int(),
})

export {
  alertsOutput,
  changeOutput,
  deleteOutput,
  dividendsOutput,
  expectedIncomeOutput,
  exposureOutput,
  fxOutput,
  historyOutput,
  holdingsOutput,
  importOutput,
  importTransactionsOutput,
  methodologyOutput,
  portfolioReturnOutput,
  researchNoteOutput,
  returnOutput,
  rowPage,
  summaryOutput,
  writeOutput,
}
