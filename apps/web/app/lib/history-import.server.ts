import {
  CAN_ADD,
  FIND_SYMBOLS,
  type HistoryAdditions,
  type HistoryImportAnswer,
  type HistoryNotice,
  type HistoryReview,
  type HistoryReviewRow,
  historyCounts,
  historyHoldingField,
  historyOutlooks,
  MAX_TRADE_ROWS,
  newEntriesIn,
  newKindField,
  newSymbolField,
  type PlannedRow,
  planHistory,
  readingKey,
  readOutlookRates,
  type TradeOutlook,
} from '@portfolio/shared'
import { accountOptions } from './cms-docs.server'
import type { CmsReader } from './cms-read.server'
import { codeOf, named } from './holdings-import.server'
import { keepLearnt, readKeptMemory } from './import-memory.server'
import {
  type AskedIsins,
  askedAfter,
  askedIn,
  type FindSymbols,
  type IsinLookup,
  isinsToFind,
  listingHint,
  notAsked,
  onlyListing,
  searchData,
} from './isin-lookup'
import { textOf, todayIso } from './ledger-fields'
import type { SheetRead } from './list-files'
import { listIn, refused } from './list-upload.server'
import { draftIdOf, isBlocked, newAccountOf, unpriced } from './new-holdings'
import { type Additions, addHoldings, checkAdditions, NOT_ADDED } from './new-holdings.server'
import type { FormFailure } from './payload-errors'
import { computePortfolio, type Portfolio } from './portfolio.server'
import type { AccountOption } from './select-options'
import { distinctNames, type HoldingChoice, holdingChoices } from './transactions'
import { listTransactions, type RowFailure, recordHistory } from './transactions.server'
import {
  ALL_RECORDED,
  EMPTY_HISTORY,
  fitsHistory,
  NOTHING_TO_SAVE,
  type ReadHistory,
  readFrom,
  readHistory,
  tooManyTrades,
} from './transactions-import'

const IMPORT_ID = /^[\w-]{36}$/u

export interface Review {
  readonly list: ReadHistory
  readonly rows: readonly PlannedRow[]
  readonly outlooks: readonly TradeOutlook[]
  readonly choices: readonly HoldingChoice[]
  readonly additions: Additions
  /** Where new holdings can go. */
  readonly accounts: readonly AccountOption[]
  readonly importId: string
  readonly readingKey: string
}

async function reviewOf(
  cms: CmsReader,
  list: ReadHistory,
  {
    portfolio,
    recorded,
    importId,
    additions,
  }: {
    readonly portfolio: Portfolio
    readonly recorded: Awaited<ReturnType<typeof listTransactions>>
    readonly importId: string
    readonly additions: Additions
  },
): Promise<Review> {
  const rows = planHistory(list.rows, recorded)
  const added = newEntriesIn(rows)
  const names = distinctNames(portfolio.holdings, portfolio.accounts)
  const factorOn = await readOutlookRates((path) => cms.read(path), recorded, added)
  const outlooks = historyOutlooks(
    portfolio.holdings.map((holding) => ({
      ...holding,
      name: names.get(holding.id) ?? holding.name,
    })),
    portfolio,
    { recorded, added, today: todayIso(portfolio.timeZone), factorOn },
  )
  return {
    list,
    rows,
    outlooks,
    choices: holdingChoices(portfolio.holdings, names, () => null),
    additions,
    accounts: accountOptions(portfolio.accounts).filter(({ archived }) => !archived),
    importId,
    readingKey: await readingKey(list.rows),
  }
}

/** Asks for the symbols that are missing, and writes them where the member would type them. */
async function fillSymbols(
  form: FormData,
  { newHoldings, instruments }: ReadHistory,
  find: FindSymbols,
): Promise<IsinLookup | null> {
  const missing = unpriced(newHoldings)
  const isins = isinsToFind(missing, askedIn(form))
  if (isins.length === 0) {
    return null
  }
  const placeOf = new Map(instruments.map(({ place, was }) => [place, was]))
  if (missing.some(({ place }) => (placeOf.get(place) ?? -1) === -1)) {
    return notAsked(isins)
  }
  const lookup = await find(isins)
  for (const { place, isin, kind } of missing) {
    const was = placeOf.get(place)
    const listing = onlyListing(lookup, isin)
    if (was !== undefined && listing !== null) {
      form.set(newSymbolField(was), listing.symbol)
      // What the app calls a security that nothing else is known of.
      if (kind === 'stock') {
        form.set(newKindField(was), listing.kind)
      }
    }
  }
  return lookup
}

export type HistoryAnswer =
  | {
      readonly kind: 'refused'
      readonly failure: FormFailure
      readonly review: Review | null
      readonly lookup?: IsinLookup | null
      readonly text?: string
      readonly sheet?: SheetRead | null
    }
  | {
      readonly kind: 'review'
      readonly review: Review
      /** What a search for the symbols of its ISINs found, when this step asked for one. */
      readonly lookup: IsinLookup | null
      /** The sheet the list comes from, when the file has others. */
      readonly sheet: SheetRead | null
      readonly notice: HistoryNotice | null
      /** Why a row was not saved, by its place in the list. */
      readonly failures: ReadonlyMap<number, RowFailure>
    }
  | { readonly kind: 'saved'; readonly count: number }

/**
 * One step of the import, for the website and the phone: reads the list with the answers given so
 * far, and saves it once the member has seen the rows as they are read now. `onAdded` runs when
 * holdings were added on the way. Without `find` the step never looks for symbols.
 */
export async function importHistory(
  cms: CmsReader,
  form: FormData,
  onAdded: () => void = () => undefined,
  find?: FindSymbols,
): Promise<HistoryAnswer> {
  const refuse = (
    failure: FormFailure,
    kept: {
      readonly text?: string
      readonly review?: Review
      readonly lookup?: IsinLookup | null
      readonly sheet?: SheetRead | null
    } = {},
  ): HistoryAnswer => ({ kind: 'refused', failure, review: null, ...kept })
  const read = await listIn(form, EMPTY_HISTORY, fitsHistory)
  if (!('text' in read)) {
    const { sheet = null, ...failure } = read
    return refuse(failure, { sheet })
  }
  const { text, sheet } = read
  const [portfolio, recorded, stored] = await Promise.all([
    computePortfolio(cms),
    listTransactions(cms),
    readKeptMemory(cms),
  ])
  const readAgain = (holdings: Portfolio['holdings']) =>
    readHistory(form, text, portfolio.breakdown.baseCurrency, holdings, stored.memory)
  let list = readAgain(portfolio.holdings)
  if (list.rows.length === 0) {
    return refuse(refused(EMPTY_HISTORY, 'import-empty'), { text, sheet })
  }
  if (list.rows.length > MAX_TRADE_ROWS) {
    return refuse(refused(tooManyTrades(list.rows.length), 'import-too-many'), { text, sheet })
  }
  const lookup =
    find !== undefined && textOf(form, 'intent') === FIND_SYMBOLS
      ? await fillSymbols(form, list, find)
      : null
  if (lookup !== null && lookup.listings.size > 0) {
    list = readAgain(portfolio.holdings)
  }
  const sentId = textOf(form, 'importId')
  const importId = IMPORT_ID.test(sentId) ? sentId : crypto.randomUUID()
  const account = newAccountOf(form, portfolio.accounts)
  const addKey = textOf(form, 'addKey')
  const adding = list.newHoldings.some((one) => one.adding)
  const asked = textOf(form, 'intent') === 'save'
  const unchecked = { account, planKey: '', problems: new Map() }
  const shown = await reviewOf(cms, list, { portfolio, recorded, importId, additions: unchecked })
  const added =
    asked &&
    textOf(form, 'readFrom') === readFrom(list.reading.columns) &&
    textOf(form, 'readingKey') === shown.readingKey &&
    (!adding || addKey !== '')
      ? await addHoldings(cms, list, { account, held: portfolio.holdings, planKey: addKey })
      : null
  if (added?.state === 'refused') {
    return refuse(added.failure, { text, review: shown, sheet })
  }
  if (added?.state !== 'added') {
    const checked = await checkAdditions(cms, list, { account, held: portfolio.holdings })
    const review = { ...shown, additions: checked.additions }
    if (checked.failure !== null) {
      return refuse(checked.failure, { text, review, lookup, sheet })
    }
    return {
      kind: 'review',
      // A new check can change what a row says, so its rows go by another name.
      review: { ...review, importId: crypto.randomUUID() },
      lookup,
      sheet,
      notice: asked ? { code: 'read-again' } : null,
      failures: new Map(),
    }
  }
  const entries = newEntriesIn(shown.rows)
  if (entries.length === 0) {
    // A save whose answer was lost comes back to rows that it has already recorded.
    const { recorded: known, leftOut } = historyCounts(shown.rows)
    return refuse(
      known === 0 && leftOut > 0
        ? refused(NOTHING_TO_SAVE, 'import-nothing')
        : refused(ALL_RECORDED, 'import-recorded'),
      { text, review: shown, sheet },
    )
  }
  const { ids } = added
  if (ids.size > 0) {
    onAdded()
  }
  const ready = entries.flatMap((entry) => {
    const holdingId = entry.holdingId < 0 ? ids.get(entry.holdingId) : entry.holdingId
    return holdingId === undefined ? [] : [{ ...entry, holdingId }]
  })
  const failures = new Map<number, RowFailure>([
    ...(await recordHistory(cms, importId, ready)),
    ...entries
      .filter(({ holdingId }) => holdingId < 0 && !ids.has(holdingId))
      .map(
        ({ at, holdingId }) => [at, rowFailure(added.reasons.get(holdingId) ?? NOT_ADDED)] as const,
      ),
  ])
  const count = entries.length - failures.size
  // Not after a part of it: another symbol would give the rows that are left another name.
  if (failures.size === 0) {
    await keepLearnt(cms, stored, list.learnt)
    return { kind: 'saved', count }
  }
  const [now, known] = await Promise.all([
    ids.size === 0 ? portfolio : computePortfolio(cms),
    listTransactions(cms),
  ])
  // The page that was sent does not know the new ids yet.
  for (const { place, was } of list.instruments) {
    const id = ids.get(draftIdOf(place))
    if (id !== undefined) {
      form.set(historyHoldingField(was), String(id))
    }
  }
  const again = ids.size === 0 ? list : readAgain(now.holdings)
  const { additions } = await checkAdditions(cms, again, { account, held: now.holdings })
  return {
    kind: 'review',
    // By the same name, so that a row that is still being saved is not saved again.
    review: await reviewOf(cms, again, { portfolio: now, recorded: known, importId, additions }),
    lookup,
    sheet,
    notice: { code: 'partly-saved', saved: count, of: entries.length },
    failures,
  }
}

const rowFailure = (message: string): RowFailure => {
  const code = codeOf(message)
  return code === undefined ? { message } : { code, message }
}

const failureData = (unsaved: RowFailure | undefined): HistoryReviewRow['failure'] =>
  unsaved === undefined ? null : { code: unsaved.code ?? null, message: unsaved.message }

function additionsData(
  { list, additions: { account, planKey, problems }, accounts }: Review,
  lookup: IsinLookup | null,
  asked: AskedIsins,
): HistoryAdditions {
  return {
    account,
    accounts: accounts.map(({ value, label }) => ({ id: Number(value), name: label })),
    planKey,
    holdings: list.newHoldings.map(({ isin, currency: _currency, ...one }) => ({
      ...one,
      problem: one.adding ? (problems.get(one.place) ?? null) : null,
      listing: listingHint(lookup, asked, { isin, symbol: one.symbol }),
    })),
    search: searchData(lookup, asked, unpriced(list.newHoldings)),
  }
}

/** The same review for the phone, which has no form to read it from. */
function reviewData(
  form: FormData,
  review: Review,
  {
    sheet = null,
    lookup = null,
    failures = new Map(),
  }: {
    readonly sheet?: SheetRead | null | undefined
    readonly lookup?: IsinLookup | null | undefined
    readonly failures?: ReadonlyMap<number, RowFailure>
  },
): HistoryReview {
  const { list, rows, outlooks, choices, importId, readingKey: key, additions } = review
  const { reading } = list
  return {
    text: list.text,
    sheet: sheet === null ? null : sheet.name,
    sheets: sheet?.all ?? [],
    importId,
    readingKey: key,
    readFrom: readFrom(reading.columns),
    headers: list.headers,
    columns: reading.columns,
    dayOrder: reading.dayOrder,
    guessedOrder: list.guessedOrder,
    decimalMark: reading.decimalMark,
    guessedMark: list.guessedMark,
    currency: reading.currency,
    feesNotAdded: list.feesNotAdded,
    instruments: list.instruments,
    choices: choices.map(({ value, name, closed }) => ({ id: Number(value), name, closed })),
    rows: rows.map(({ at, symbol, name, state, read, holdingId }) => ({
      at,
      label: symbol || name,
      state,
      trade: typeof read === 'object' ? read : null,
      failure: failureData(failures.get(at)),
      blocked: isBlocked({ holdingId }, additions),
    })),
    outlooks: outlooks.map(({ holdingId, name, read }) => ({
      holdingId,
      name,
      gap: read.ok ? null : read.gap,
      rate: read.ok ? read.performance.rate : null,
      yearly: read.ok && read.performance.yearly,
    })),
    ...(form.has(CAN_ADD)
      ? { additions: additionsData(review, lookup, askedAfter(form, lookup)) }
      : {}),
  }
}

/** One step of the import as the phone reads it, or the refusal of a list with nothing to show. */
export async function importHistoryData(
  cms: CmsReader,
  form: FormData,
  onAdded?: () => void,
  find?: FindSymbols,
): Promise<HistoryImportAnswer | FormFailure> {
  const answer = await importHistory(cms, form, onAdded, find)
  switch (answer.kind) {
    case 'saved':
      return { state: 'saved', count: answer.count }
    case 'review':
      return {
        state: 'review',
        review: reviewData(form, answer.review, answer),
        notice: answer.notice,
      }
    default:
      return answer.review !== null &&
        (answer.failure.code === 'import-recorded' || answer.failure.code === 'import-nothing')
        ? {
            state: 'review',
            review: reviewData(form, answer.review, answer),
            notice: { code: answer.failure.code },
          }
        : named(answer.failure)
  }
}
