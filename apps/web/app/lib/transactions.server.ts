import {
  buildFxIndex,
  type CurrencyCode,
  type Held,
  pendingSplitOf,
  resolveConversion,
} from '@portfolio/shared'
import { asRelationId, type HoldingDoc } from './cms-docs.server'
import { asNumber, asText, docsOf, query } from './cms-json'
import { type CmsReader, readAllPages } from './cms-read.server'
import { dateInputValue, type FormRead } from './ledger-fields'
import { writeDoc } from './ledger-write.server'
import type { Portfolio } from './portfolio.server'
import { type TransactionDoc, toTransaction } from './transactions'

/** Every entry, or those of one holding, latest first. */
export async function listTransactions(
  cms: CmsReader,
  holding: string | null = null,
): Promise<readonly TransactionDoc[]> {
  const { docs } = await readAllPages(cms, '/api/transactions', {
    depth: '0',
    sort: '-date,-id',
    ...(holding === null ? {} : { 'where[holding][equals]': holding }),
  })
  return docs.flatMap((doc) => {
    const entry = toTransaction(doc)
    return entry === null ? [] : [entry]
  })
}

const SAVED_BEFORE =
  'This form was already saved once, with other figures. Correct that transaction from the list, ' +
  'or open a new form to record another one.'

const SAME_FIELDS = ['type', 'quantity', 'amount', 'currency'] as const

const sameEntry = (doc: Record<string, unknown>, body: Record<string, unknown>): boolean =>
  asRelationId(doc['holding']) === body['holding'] &&
  dateInputValue(asText(doc['date'])) === dateInputValue(asText(body['date'])) &&
  SAME_FIELDS.every((field) => (doc[field] ?? null) === (body[field] ?? null))

interface Recorded {
  readonly holding: number | null
  readonly id: number | null
}

/**
 * Saves a new entry once, however often the form is sent. A trade changes its holding, so when the
 * answer to the first try was lost, a second one must find that entry instead of adding another.
 */
export async function recordOnce(
  cms: CmsReader,
  body: Record<string, unknown>,
): Promise<FormRead<Recorded>> {
  const holding = asNumber(body['holding'])
  const saved = await writeDoc(cms, '/api/transactions', 'POST', body)
  if (saved.ok) {
    return { ok: true, value: { holding, id: saved.id } }
  }
  const requestId = body['requestId']
  if (typeof requestId !== 'string') {
    return { ok: false, failure: saved.failure }
  }
  const [earlier] = docsOf(
    await cms.read(
      `/api/transactions?${query({ depth: '0', limit: '1', 'where[requestId][equals]': requestId })}`,
    ),
  )
  if (earlier === undefined) {
    return { ok: false, failure: saved.failure }
  }
  return sameEntry(earlier, body)
    ? { ok: true, value: { holding, id: asNumber(earlier['id']) } }
    : { ok: false, failure: { message: SAVED_BEFORE, fields: {} } }
}

type Rates = Pick<Portfolio, 'fxRates'>

/** The factor that turns an amount in `from` into `to` at the stored rates, or null without one. */
export function factorBetween(
  { fxRates }: Rates,
  from: CurrencyCode,
  to: CurrencyCode,
): number | null {
  const conversion = resolveConversion(from, to, buildFxIndex(fxRates, to))
  return conversion === undefined ? null : conversion.factor
}

/** The holding as its return needs it. A closed holding holds nothing, whatever it still records. */
export function heldOf(
  holding: HoldingDoc,
  portfolio: Portfolio,
  entries: readonly TransactionDoc[],
): Held {
  const { breakdown, splits } = portfolio
  const valued = breakdown.holdings.find((entry) => entry.holdingId === holding.id)
  return {
    quantity: holding.closedAt === null ? holding.quantity : 0,
    splitPending: pendingSplitOf(holding, splits) !== undefined,
    outdated:
      holding.valuation === 'manual' &&
      entries.some(
        ({ changesHolding, recordedAt }) =>
          changesHolding && recordedAt !== null && recordedAt > (holding.manualValueAsOf ?? ''),
      ),
    valueIn: (currency) => {
      if (valued?.nativeCurrency === currency) {
        return valued.nativeValue
      }
      if (valued === undefined || valued.value === null) {
        return null
      }
      const factor = factorBetween(portfolio, breakdown.baseCurrency, currency)
      return factor === null ? null : valued.value * factor
    },
  }
}
