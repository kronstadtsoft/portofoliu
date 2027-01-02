import {
  FIND_SYMBOLS,
  type HoldingsImportAnswer,
  type HoldingsNotice,
  type HoldingsReview,
  type ImportAnswer,
  kindName,
  MAX_IMPORT_ROWS,
  symbolName,
} from '@portfolio/shared'
import { phrase } from '../i18n/text'
import { getSettings, listHoldings } from './cms-docs.server'
import type { CmsReader } from './cms-read.server'
import {
  accountIdOf,
  EMPTY_LIST,
  fitsHoldings,
  type KnownSecurities,
  NOTHING_CHOSEN,
  NOTHING_KNOWN,
  nameKey,
  type ReadList,
  readList,
  sentRows,
  tooManyRows,
} from './holdings-import'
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
import { HELD_DIRECTLY, textOf } from './ledger-fields'
import type { SheetRead } from './list-files'
import { listIn, refused } from './list-upload.server'
import { type FormFailure, NO_FAILURE, readFailure } from './payload-errors'

export const CONFLICT = 409

const IMPORT_PATH = '/api/holdings/import'

const NOT_CHECKED = phrase('The list could not be checked. Try again in a moment.')

type Asked =
  | { readonly ok: true; readonly answer: ImportAnswer }
  | { readonly ok: false; readonly status: number; readonly failure: FormFailure }

interface Question {
  readonly accountId: number | null
  readonly rows: readonly Record<string, unknown>[]
  /** Saves the plan that it names. Without it nothing is saved. */
  readonly planKey?: string | undefined
}

/** Compares rows with an account of the ledger. */
export async function askLedger(
  cms: CmsReader,
  question: Question,
  unanswered: string,
): Promise<Asked> {
  const response = await cms.fetch(IMPORT_PATH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(question),
  })
  return response.ok
    ? { ok: true, answer: (await response.json()) as ImportAnswer }
    : { ok: false, status: response.status, failure: await readFailure(response, unanswered) }
}

const ask = (cms: CmsReader, { draft, sent }: ReadList, planKey?: string): Promise<Asked> =>
  askLedger(cms, { accountId: accountIdOf(draft), rows: sent, planKey }, NOT_CHECKED)

/**
 * Reads a list, and once more with the names of the ledger when a row has an ISIN and no symbol. It
 * may be a holding that is there already, which would be added a second time without its symbol.
 */
async function readWithSymbols(
  cms: CmsReader,
  memory: KnownSecurities['memory'],
  account: string,
  read: (known: KnownSecurities) => ReadList,
): Promise<ReadList> {
  const list = read({ ...NOTHING_KNOWN, memory })
  if (!list.rows.some(({ isin, symbol }) => isin !== null && symbol === '')) {
    return list
  }
  const symbols = new Map<string, Set<string>>()
  const unpriced = new Set<string>()
  for (const { name, symbol, closedAt, accountId } of await listHoldings(cms)) {
    if (closedAt !== null) {
      continue
    }
    if (symbol === null) {
      if (String(accountId ?? HELD_DIRECTLY) === account) {
        unpriced.add(nameKey(name))
      }
    } else {
      symbols.set(nameKey(name), (symbols.get(nameKey(name)) ?? new Set()).add(symbol))
    }
  }
  const byName = new Map(
    [...symbols].flatMap(([name, [symbol, other]]) =>
      symbol === undefined || other !== undefined ? [] : [[name, symbol] as const],
    ),
  )
  return read({ memory, byName, unpriced })
}

/** Asks for the symbols that are missing, and writes them where the member would type them. */
async function fillSymbols(
  form: FormData,
  list: ReadList,
  find: FindSymbols,
): Promise<IsinLookup | null> {
  const isins = isinsToFind(list.findable, askedIn(form))
  if (isins.length === 0) {
    return null
  }
  if (!list.asOnPage) {
    return notAsked(isins)
  }
  const lookup = await find(isins)
  for (const { at, isin, kind } of list.findable) {
    const listing = onlyListing(lookup, isin)
    if (listing !== null) {
      form.set(symbolName(at), listing.symbol)
      // With a symbol, `cash` is the type of the account and says nothing of the holding.
      if (kind === null || kind === 'cash') {
        form.set(kindName(at), listing.kind)
      }
    }
  }
  return lookup
}

export type HoldingsAnswer =
  | {
      readonly kind: 'refused'
      readonly failure: FormFailure
      readonly list: ReadList | null
      readonly text?: string
      readonly sheet: SheetRead | null
    }
  | {
      readonly kind: 'review'
      readonly list: ReadList
      readonly sheet: SheetRead | null
      /** What a search for the symbols of its ISINs found, when this step asked for one. */
      readonly lookup: IsinLookup | null
      /** Null when the rows could not be checked again after a save. `failure` says why. */
      readonly answer: ImportAnswer | null
      readonly failure: FormFailure
      readonly notice: HoldingsNotice | null
      /** Why a row was not saved, by its number in the plan. */
      readonly failures: Readonly<Record<number, string>>
    }
  | { readonly kind: 'saved'; readonly count: number }

/**
 * One step of the import, for the website and the phone: reads the list with the answers given so
 * far, and saves it once the member has seen what would change. `onSaved` runs when any row was.
 * Without `find` the step never looks for symbols.
 */
export async function importHoldings(
  cms: CmsReader,
  form: FormData,
  onSaved: () => void,
  find?: FindSymbols,
): Promise<HoldingsAnswer> {
  const read = await listIn(form, EMPTY_LIST, fitsHoldings)
  if (!('text' in read)) {
    const { sheet = null, ...failure } = read
    return { kind: 'refused', failure, list: null, sheet }
  }
  const { text, sheet } = read
  const refuse = (failure: FormFailure, kept: ReadList | null = null): HoldingsAnswer => ({
    kind: 'refused',
    failure,
    list: kept,
    text,
    sheet,
  })
  const [{ baseCurrency }, stored] = await Promise.all([getSettings(cms), readKeptMemory(cms)])
  const readAgain = () =>
    readWithSymbols(cms, stored.memory, textOf(form, 'account'), (known) =>
      readList(form, text, baseCurrency, known),
    )
  let list = await readAgain()
  if (list.rows.length === 0) {
    return refuse(refused(EMPTY_LIST, 'import-empty'))
  }
  if (list.rows.length > MAX_IMPORT_ROWS) {
    return refuse(refused(tooManyRows(list.rows.length), 'import-too-many-holdings'))
  }
  if (list.sent.length === 0) {
    return refuse(refused(NOTHING_CHOSEN, 'import-nothing'), list)
  }
  const lookup =
    find !== undefined && textOf(form, 'intent') === FIND_SYMBOLS
      ? await fillSymbols(form, list, find)
      : null
  if (lookup !== null && lookup.listings.size > 0) {
    list = await readAgain()
  }
  const planKey = textOf(form, 'planKey')
  const saving = textOf(form, 'intent') === 'save' && planKey !== ''
  const saved = saving ? await ask(cms, list, planKey) : null
  if (saved !== null && !saved.ok && saved.status !== CONFLICT) {
    return refuse(saved.failure, list)
  }
  const outcomes = saved?.ok === true ? (saved.answer.outcomes ?? []) : []
  const failures = Object.fromEntries(
    outcomes.flatMap((outcome) => ('failure' in outcome ? [[outcome.row, outcome.failure]] : [])),
  )
  const failed = Object.keys(failures).length
  const count = outcomes.length - failed
  if (count > 0) {
    onSaved()
    await keepLearnt(cms, stored, list.learnt)
  }
  if (saved?.ok === true && failed === 0) {
    return { kind: 'saved', count }
  }
  // The rows are already saved, or not, whatever becomes of the check after it.
  const checked = await ask(cms, list).catch((error: unknown): Asked => {
    if (saved?.ok !== true) {
      throw error
    }
    return { ok: false, status: 0, failure: refused(NOT_CHECKED) }
  })
  return {
    kind: 'review',
    list,
    sheet,
    lookup,
    answer: checked.ok ? checked.answer : null,
    failure: checked.ok ? NO_FAILURE : checked.failure,
    notice:
      saved === null
        ? null
        : saved.ok
          ? { code: 'partly-saved', saved: count, of: outcomes.length }
          : { code: 'changed' },
    failures,
  }
}

// The ledger writes its reasons as sentences. The phone has its own words for these.
const REASON_CODES: readonly (readonly [start: string, code: string])[] = [
  ['This row could not be saved.', 'row-not-saved'],
  ['Not saved: the import ran out of time.', 'row-out-of-time'],
  ['Not saved: this holding changed while the import was running.', 'row-changed'],
  ['Not saved: its holding could not be added.', 'row-holding-not-added'],
  ['The new holdings could not be checked.', 'additions-not-checked'],
  ['Too many imports in a short time.', 'import-too-often'],
  ['That account is archived', 'import-account-archived'],
  ['No account with that id', 'import-account-gone'],
]

export const codeOf = (message: string | null): string | undefined =>
  REASON_CODES.find(([start]) => message?.startsWith(start))?.[1]

export const named = (failure: FormFailure): FormFailure => {
  const { message, code = codeOf(message) } = failure
  return code === undefined ? failure : { ...failure, code }
}

const failureData = (message: string | undefined) =>
  message === undefined ? null : { code: codeOf(message) ?? null, message }

function reviewData(
  list: ReadList,
  sheet: SheetRead | null,
  answer: ImportAnswer | null,
  failures: Readonly<Record<number, string>>,
  lookup: IsinLookup | null,
  asked: AskedIsins,
): HoldingsReview {
  const { draft } = list
  const sent = sentRows(list)
  const lines = new Map(answer?.lines.map((line) => [sent[line.row - 1], line]))
  return {
    text: draft.text,
    sheet: sheet === null ? null : sheet.name,
    sheets: sheet?.all ?? [],
    account: accountIdOf(draft),
    headers: list.headers,
    columns: draft.columns,
    decimalMark: draft.decimalMark,
    guessedMark: list.guessedMark,
    currency: draft.currency,
    rows: list.rows.map((row) => ({
      ...row,
      listing: listingHint(lookup, asked, row),
      line: lines.get(row.at) ?? null,
      failure: failureData(failures[sent.indexOf(row.at) + 1]),
    })),
    planKey: answer === null ? '' : answer.planKey,
    notListed: answer?.notListed.map(({ name }) => name) ?? [],
    search: searchData(lookup, asked, list.findable),
  }
}

/** The same step as the phone reads it, or the refusal when there is nothing new to show. */
export async function importHoldingsData(
  cms: CmsReader,
  form: FormData,
  onSaved: () => void,
  find?: FindSymbols,
): Promise<HoldingsImportAnswer | FormFailure> {
  const answer = await importHoldings(cms, form, onSaved, find)
  if (answer.kind === 'saved') {
    return { state: 'saved', count: answer.count }
  }
  const { list, sheet } = answer
  if (answer.kind === 'refused') {
    return list !== null && answer.failure.code === 'import-nothing'
      ? {
          state: 'review',
          review: reviewData(list, sheet, null, {}, null, askedIn(form)),
          notice: { code: 'import-nothing' },
        }
      : named(answer.failure)
  }
  const { failure, notice, failures, lookup } = answer
  return answer.answer === null && notice?.code !== 'partly-saved'
    ? named(failure)
    : {
        state: 'review',
        review: reviewData(
          answer.list,
          sheet,
          answer.answer,
          failures,
          lookup,
          askedAfter(form, lookup),
        ),
        notice,
      }
}
