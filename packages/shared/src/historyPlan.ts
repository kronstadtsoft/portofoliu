import type { HistoryRowState } from './historyImport'
import { type FactorOn, readFactorOn } from './indexReturn'
import { asArray, asNonEmptyString, asRecord } from './json'
import {
  heldOf,
  type LedgerTransaction,
  MAX_ENTRIES_PER_CALL,
  type RecordedEntry,
} from './ledgerTransactions'
import { sha256Hex } from './secrets'
import { folded } from './textSearch'
import type { ReadTrade, TradeRow } from './tradeTable'
import { isIncome, type PerformanceRead, performanceOf, type TransactionType } from './transactions'

/** What a list of past trades comes to in a ledger, whoever read the list. */

export interface HistoryRow extends TradeRow {
  /** The place of the row in the list, from 0. */
  readonly at: number
  readonly included: boolean
  readonly holdingId: number | null
}

/** What stands for the holding of a row that has none in the ledger yet. */
export const historyKeyOf = ({ symbol, name, isin }: TradeRow): string =>
  folded(symbol || [name, isin ?? ''].join(' ')).trim()

export interface PlannedRow extends HistoryRow {
  readonly state: HistoryRowState
}

export interface NewEntry extends ReadTrade {
  readonly at: number
  readonly holdingId: number
}

type Sameness = Pick<ReadTrade, 'type' | 'day' | 'quantity' | 'amount' | 'currency'>

const sameness = (holdingId: number, entry: Sameness): string =>
  [holdingId, entry.type, entry.day, entry.quantity, entry.amount, entry.currency].join('|')

/** The items by a key, in the order in which each key first appears. */
function grouped<T, K>(items: readonly T[], keyFor: (item: T) => K): ReadonlyMap<K, readonly T[]> {
  const groups = new Map<K, T[]>()
  for (const item of items) {
    const group = groups.get(keyFor(item)) ?? []
    group.push(item)
    groups.set(keyFor(item), group)
  }
  return groups
}

const PAYOUT_DIGITS = 6

/**
 * Joins a tax that a broker lists in a row of its own to the payout it was kept back from, which is
 * then what was left of it. The largest tax goes first, to a payout of the same day, holding and
 * currency that is larger than it, if there is one without a tax yet. A tax without such a payout
 * stays a fee. What the ledger already has, a payout in full or a tax as a fee, is not joined: that
 * would save it a second time.
 */
function withTaxJoined(
  rows: readonly HistoryRow[],
  isRecorded: (row: HistoryRow) => boolean,
): readonly HistoryRow[] {
  const keyOf = (row: HistoryRow, { day, currency }: ReadTrade, type: TransactionType): string =>
    [row.holdingId ?? historyKeyOf(row), day, currency, type].join('|')
  const taxes = rows.flatMap((row, place) =>
    typeof row.read === 'object' && row.taxOn !== undefined && !isRecorded(row)
      ? [{ place, amount: row.read.amount, key: keyOf(row, row.read, row.taxOn) }]
      : [],
  )
  if (taxes.length === 0) {
    return rows
  }
  const payouts = grouped(
    rows.flatMap((row, place) =>
      typeof row.read === 'object' &&
      isIncome(row.read.type) &&
      row.read.taxWithheld === undefined &&
      !isRecorded(row)
        ? [
            {
              row,
              place,
              read: row.read,
              left: row.read.amount,
              key: keyOf(row, row.read, row.read.type),
            },
          ]
        : [],
    ),
    ({ key }) => key,
  )
  const joined = [...rows]
  for (const { place, amount, key } of [...taxes].sort((one, other) => other.amount - one.amount)) {
    const larger = (payouts.get(key) ?? []).filter(({ left }) => left > amount)
    const payout = larger.find(({ left, read }) => left === read.amount) ?? larger[0]
    const tax = rows[place]
    if (payout !== undefined && tax !== undefined) {
      const { read, row } = payout
      payout.left = Number((payout.left - amount).toFixed(PAYOUT_DIGITS))
      const taxWithheld = Number((read.amount - payout.left).toFixed(PAYOUT_DIGITS))
      joined[payout.place] = { ...row, read: { ...read, amount: payout.left, taxWithheld } }
      joined[place] = { ...tax, read: 'tax-of-income' }
    }
  }
  return joined
}

interface DatedRow {
  readonly row: HistoryRow
  readonly day: string
}

/** Above zero for rows whose days run forward, and below it when the latest comes first. */
const directionOf = (rows: readonly DatedRow[]): number =>
  rows.reduce((sum, { day }, at) => sum + Math.sign(day.localeCompare(rows[at - 1]?.day ?? day)), 0)

/**
 * The oldest first, because the return reads one day of a holding in the order it was recorded.
 * Trades of one day go by their times. Without times they keep the order of the list, or its
 * reverse when the days run backwards: those of the holding, or of the whole list if the holding
 * has only one day.
 */
function inOrder(rows: readonly HistoryRow[]): readonly HistoryRow[] {
  const dated = rows.flatMap((row) =>
    typeof row.read === 'object' ? [{ row, day: row.read.day }] : [],
  )
  const groups = [...grouped(dated, ({ row }) => row.holdingId ?? historyKeyOf(row)).values()]
  const overall = groups.reduce((sum, group) => sum + directionOf(group), 0)
  return groups
    .flatMap((group) =>
      [
        ...grouped(
          (directionOf(group) || overall) < 0 ? [...group].reverse() : group,
          ({ day }) => day,
        ),
      ].map(([day, own]) => {
        const trades = own.map(({ row }) => row)
        const untimed = trades.some(
          ({ time, read }) => time === null && typeof read === 'object' && read.quantity !== null,
        )
        return {
          day,
          trades: untimed
            ? trades
            : trades.sort((left, right) => (left.time ?? '').localeCompare(right.time ?? '')),
        }
      }),
    )
    .sort((left, right) => left.day.localeCompare(right.day))
    .flatMap(({ trades }) => trades)
}

/**
 * What each row comes to. A row that the ledger already has is not saved again, so a longer list
 * from the same broker adds only what is new. Of two equal rows the one that is saved first counts
 * as recorded first, so that a save that stopped between them goes on with the other.
 */
export function planHistory(
  listed: readonly HistoryRow[],
  recorded: readonly LedgerTransaction[],
): readonly PlannedRow[] {
  const there = new Map<string, number>()
  for (const entry of recorded) {
    const key = sameness(entry.holdingId, entry)
    there.set(key, (there.get(key) ?? 0) + 1)
  }
  const rows = withTaxJoined(
    listed,
    ({ holdingId, read }) =>
      typeof read === 'object' && holdingId !== null && there.has(sameness(holdingId, read)),
  )
  const recordedAt = new Set<number>()
  // A twin that was left out was not the one recorded, as long as another could be.
  const inTurn = inOrder(rows)
  for (const { at, read, holdingId } of [
    ...inTurn.filter(({ included }) => included),
    ...inTurn.filter(({ included }) => !included),
  ]) {
    const key = typeof read === 'object' && holdingId !== null ? sameness(holdingId, read) : ''
    const left = there.get(key) ?? 0
    if (left > 0) {
      there.set(key, left - 1)
      recordedAt.add(at)
    }
  }
  const stateOf = ({ at, read, holdingId, included }: HistoryRow): HistoryRowState => {
    if (typeof read === 'string') {
      return read
    }
    if (holdingId === null) {
      return 'no-holding'
    }
    if (recordedAt.has(at)) {
      return 'recorded'
    }
    return included ? 'new' : 'left-out'
  }
  return rows.map((row) => ({ ...row, state: stateOf(row) }))
}

/** The rows to save, in the order to save them. */
export function newEntriesIn(rows: readonly PlannedRow[]): readonly NewEntry[] {
  const fresh = new Set(rows.flatMap(({ at, state }) => (state === 'new' ? [at] : [])))
  return inOrder(rows).flatMap(({ at, read, holdingId }) =>
    fresh.has(at) && typeof read === 'object' && holdingId !== null
      ? [{ ...read, at, holdingId }]
      : [],
  )
}

/** Names what was shown of each row, so that a save cannot record another reading of it. */
export const readingKey = (rows: readonly HistoryRow[]): Promise<string> =>
  sha256Hex(JSON.stringify(rows.map(({ holdingId, read }) => [holdingId, read])))

/** The rates that `historyOutlooks` needs, for the holdings that get new entries. */
export const readOutlookRates = (
  read: (path: string) => Promise<unknown>,
  recorded: readonly LedgerTransaction[],
  added: readonly NewEntry[],
): Promise<FactorOn | null> => {
  const entries = [...recorded, ...added]
  return readFactorOn(
    read,
    [...new Set(added.map(({ holdingId }) => holdingId))].map((id) =>
      entries.flatMap(({ holdingId, currency }) => (holdingId === id ? [currency] : [])),
    ),
  )
}

/** What the trades of one holding say once the list is saved with those already recorded. */
export interface TradeOutlook {
  readonly holdingId: number
  readonly name: string
  readonly added: number
  readonly quantity: number
  readonly read: PerformanceRead
}

export function historyOutlooks(
  holdings: readonly (Parameters<typeof heldOf>[0] & { readonly name: string })[],
  market: Parameters<typeof heldOf>[1],
  {
    recorded,
    added,
    today,
    factorOn = null,
  }: {
    readonly recorded: readonly LedgerTransaction[]
    readonly added: readonly NewEntry[]
    readonly today: string
    /** Needed only for a holding with entries in several currencies. */
    readonly factorOn?: FactorOn | null
  },
): readonly TradeOutlook[] {
  const last = Math.max(0, ...recorded.map(({ id }) => id))
  return holdings.flatMap((holding): TradeOutlook[] => {
    const own = added.filter(({ holdingId }) => holdingId === holding.id)
    if (own.length === 0) {
      return []
    }
    const entries = [
      ...recorded.filter(({ holdingId }) => holdingId === holding.id),
      ...own.map((entry, place) => ({
        ...entry,
        id: last + 1 + place,
        taxWithheld: entry.taxWithheld ?? null,
        changesHolding: false,
        notes: entry.notes ?? null,
        recordedAt: null,
        updatedAt: null,
      })),
    ]
    const held = heldOf(holding, market, entries)
    return [
      {
        holdingId: holding.id,
        name: holding.name,
        added: own.length,
        quantity: held.quantity,
        read: performanceOf(entries, held, today, factorOn),
      },
    ]
  })
}

/** Under the time a browser or an assistant waits. What is left over is offered again. */
const SAVES_MS = 25_000

/** Why a row was not saved, in the words of the ledger where it gave any. */
export interface UnsavedRow {
  /** False when the ledger was not asked, because time ran out or an earlier part failed. */
  readonly asked: boolean
  readonly message: string | null
}

export type PartAnswer =
  | { readonly outcomes: readonly RecordedEntry[] }
  | { readonly refusal: string | null }

/**
 * Sends the entries to `/api/transactions/import` part by part, in the order given, and answers
 * with the rows that were not saved. `importId` names what the member agreed to, so that a save
 * sent twice records each row once.
 */
export async function saveHistory(
  importId: string,
  entries: readonly NewEntry[],
  post: (part: readonly Record<string, unknown>[]) => Promise<PartAnswer>,
): Promise<ReadonlyMap<number, UnsavedRow>> {
  const until = Date.now() + SAVES_MS
  const unsaved = new Map<number, UnsavedRow>()
  const sent = entries.map(({ at, holdingId, day, ...trade }) => {
    const requestId = `${importId}:${at}`
    return {
      at,
      requestId,
      body: { ...trade, holding: holdingId, date: `${day}T00:00:00.000Z`, requestId },
    }
  })
  // After a part that got no answer the ledger may still be busy with it, so the rest has to wait.
  let answering = true
  for (let from = 0; from < sent.length; from += MAX_ENTRIES_PER_CALL) {
    const part = sent.slice(from, from + MAX_ENTRIES_PER_CALL)
    const asked: boolean = answering && Date.now() < until
    const answer: PartAnswer = asked ? await post(part.map(({ body }) => body)) : { refusal: null }
    const outcomes = 'outcomes' in answer ? answer.outcomes : []
    answering &&= 'outcomes' in answer
    for (const { at, requestId } of part) {
      const outcome = outcomes.find((one) => one.requestId === requestId)
      if (outcome === undefined || outcome.failure !== undefined) {
        const refusal = 'refusal' in answer ? answer.refusal : null
        unsaved.set(at, { asked, message: outcome?.failure ?? refusal })
      }
    }
  }
  return unsaved
}

/** The outcomes in an answer of `/api/transactions/import`. */
export const outcomesIn = (answer: unknown): readonly RecordedEntry[] =>
  (asArray(asRecord(answer)?.['outcomes']) ?? []).flatMap((value) => {
    const one = asRecord(value)
    const requestId = asNonEmptyString(one?.['requestId'])
    const failure = asNonEmptyString(one?.['failure'])
    return requestId === undefined
      ? []
      : [{ requestId, ...(failure === undefined ? {} : { failure }) }]
  })
