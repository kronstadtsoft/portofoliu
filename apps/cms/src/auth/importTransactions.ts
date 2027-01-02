import {
  asArray,
  asFiniteNumber,
  asNonEmptyString,
  asRecord,
  isRequestId,
  MAX_ENTRIES_PER_CALL,
  type RecordedEntry,
  TRANSACTION_TYPES,
  toCurrencyCode,
} from '@portfolio/shared'
import { addDataAndFileToRequest, type Endpoint, type PayloadRequest } from 'payload'
import { findOwnRows } from '../fields/owner'
import { failureOf, TOO_MANY, TOO_MANY_REQUESTS, withinImports, writerOf } from './importHoldings'
import { BAD_REQUEST, refusal } from './mintKey'

const ENTRIES_REFUSAL = `Send between 1 and ${MAX_ENTRIES_PER_CALL} transactions, each with its own request id.`

const NOT_READ = 'This row is not a transaction.'

const entryFrom = (value: unknown) => {
  const sent = asRecord(value) ?? {}
  const type = TRANSACTION_TYPES.find((known) => known === sent['type'])
  const holding = asFiniteNumber(sent['holding'])
  const amount = asFiniteNumber(sent['amount'])
  const currency = toCurrencyCode(String(sent['currency']))
  const date = sent['date']
  return type === undefined ||
    holding === undefined ||
    amount === undefined ||
    currency === undefined ||
    typeof date !== 'string'
    ? null
    : {
        type,
        holding,
        amount,
        currency,
        date,
        quantity: asFiniteNumber(sent['quantity']) ?? null,
        taxWithheld: asFiniteNumber(sent['taxWithheld']) ?? null,
        notes: asNonEmptyString(sent['notes']) ?? null,
      }
}

const record = async (
  req: PayloadRequest,
  owner: number,
  requestId: string,
  value: unknown,
): Promise<RecordedEntry> => {
  const entry = entryFrom(value)
  if (entry === null) {
    return { requestId, failure: NOT_READ }
  }
  try {
    await req.payload.create({
      collection: 'transactions',
      data: { ...entry, owner, requestId, changesHolding: false },
      depth: 0,
      overrideAccess: false,
      req,
    })
    return { requestId }
  } catch (error) {
    // The same save sent twice breaks the (owner, requestId) unique index on the second one.
    const [twin] = await findOwnRows(
      req,
      'transactions',
      { and: [{ owner: { equals: owner } }, { requestId: { equals: requestId } }] },
      { requestId: true },
    )
    return twin === undefined ? { requestId, failure: failureOf(req, error) } : { requestId }
  }
}

/**
 * Records a stretch of a broker's history as trades the holdings already include, one after
 * another, because the order they are recorded in is the order within a day.
 */
const importTransactions: Endpoint = {
  path: '/import',
  method: 'post',
  handler: async (req) => {
    const writer = writerOf(req)
    if (writer instanceof Response) {
      return writer
    }
    await addDataAndFileToRequest(req)
    const entries = asArray(asRecord(req.data)?.['entries']) ?? []
    const ids = entries.map((entry) => String(asRecord(entry)?.['requestId']))
    if (
      entries.length === 0 ||
      entries.length > MAX_ENTRIES_PER_CALL ||
      new Set(ids).size !== ids.length ||
      !ids.every(isRequestId)
    ) {
      return refusal(ENTRIES_REFUSAL, BAD_REQUEST)
    }
    if (!(await withinImports(writer.id, 1))) {
      return refusal(TOO_MANY, TOO_MANY_REQUESTS)
    }
    const outcomes: RecordedEntry[] = []
    for (const [place, entry] of entries.entries()) {
      outcomes.push(await record(req, writer.id, ids[place] ?? '', entry))
    }
    return Response.json({ outcomes })
  },
}

export { importTransactions }
