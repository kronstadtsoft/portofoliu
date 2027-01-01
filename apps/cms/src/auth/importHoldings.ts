import { getCloudflareContext } from '@opennextjs/cloudflare'
import {
  asArray,
  asFiniteNumber,
  asRecord,
  HOLDING_KINDS,
  type ImportAnswer,
  type ImportChanges,
  type ImportHolding,
  type ImportLine,
  type ImportMoney,
  type ImportOutcome,
  type ImportPlan,
  type ImportRow,
  importKind,
  MAX_IMPORT_ROWS,
  planImport,
  readImportRow,
  sha256Hex,
  toCurrencyCode,
  withinRateLimit,
  workerLog,
} from '@portfolio/shared'
import {
  APIError,
  addDataAndFileToRequest,
  type Endpoint,
  type PayloadRequest,
  type Where,
} from 'payload'
import { readsOnly } from '../access/apiKey'
import { isTenantWriter } from '../access/tenant'
import { findOwnRows, ownerIdOf } from '../fields/owner'
import { claimVersion } from '../hooks/staleWrite'
import { checkSymbolsTogether, wellFormedSymbol } from '../hooks/symbolCheck'
import type { User } from '../payload-types'
import {
  BAD_REQUEST,
  CONFLICT,
  FORBIDDEN,
  NOT_ALLOWED,
  NOT_SIGNED_IN,
  refusal,
  UNAUTHORIZED,
} from './mintKey'

const NOT_FOUND = 404

const TOO_MANY_REQUESTS = 429

const SERVER_ERROR = 500

const ISO_DAY_LENGTH = '2026-12-24'.length

const DAY_MS = 86_400_000

const ROWS_REFUSAL = `Send between 1 and ${MAX_IMPORT_ROWS} rows.`

const NO_ACCOUNT = 'No account with that id exists in this ledger.'

const ARCHIVED = 'That account is archived, so it cannot hold open positions. Unarchive it first.'

const TOO_MANY = 'Too many imports in a short time. Wait a minute and try again.'

const CHANGED =
  'Nothing was saved: the rows or the ledger changed after the preview. Preview the import again.'

// Also what the later of two identical saves is told, when the other one has just written the row.
const CHANGED_MEANWHILE =
  'Not saved: this holding changed while the import was running. Import the rows again: it comes ' +
  'back as unchanged if it is already right.'

const NOT_SAVED = 'This row could not be saved.'

const OUT_OF_TIME = 'Not saved: the import ran out of time. Import the rows again to finish.'

/** Together well under the time the callers wait. */
const SYMBOL_CHECKS_MS = 18_000

const SAVES_MS = 15_000

const log = workerLog('portfolio-cms')

// A member who fixes one row at a time checks a list often, so a call is cheap. What must stay
// rare is a call that asks the price sources about many symbols, so those count for more. The limit
// lets a full list of new symbols be checked, corrected, checked and saved within one minute.
const SYMBOLS_PER_CALL = 10

const importLimiter = (): RateLimit | undefined => {
  try {
    return getCloudflareContext().env.IMPORT_LIMITER
  } catch {
    return undefined
  }
}

const withinImports = async (member: number, calls: number): Promise<boolean> => {
  const counted = await Promise.all(
    Array.from({ length: calls }, () =>
      withinRateLimit({
        binding: 'IMPORT_LIMITER',
        key: `import:${member}`,
        limiter: importLimiter(),
        log,
      }),
    ),
  )
  return counted.every(Boolean)
}

/** Whoever may write this ledger: the member in a session, or a read-write key. */
const writerOf = (req: PayloadRequest): User | Response => {
  const holder = req.user
  if (holder === null || holder.collection !== 'users') {
    return refusal(NOT_SIGNED_IN, UNAUTHORIZED)
  }
  return !isTenantWriter(holder) || readsOnly(holder) ? refusal(NOT_ALLOWED, FORBIDDEN) : holder
}

const accountRefusal = async (
  req: PayloadRequest,
  owner: number,
  account: number | null,
): Promise<Response | null> => {
  if (account === null) {
    return null
  }
  const [row] = await findOwnRows(
    req,
    'accounts',
    { and: [{ owner: { equals: owner } }, { id: { equals: account } }] },
    { archived: true },
  )
  if (row === undefined) {
    return refusal(NO_ACCOUNT, NOT_FOUND)
  }
  return row['archived'] === true ? refusal(ARCHIVED, BAD_REQUEST) : null
}

const moneyOf = (value: unknown): ImportMoney | null => {
  const record = asRecord(value)
  const amount = asFiniteNumber(record?.['amount'])
  const currency = toCurrencyCode(String(record?.['currency'] ?? ''))
  return amount === undefined || currency === undefined ? null : { amount, currency }
}

const openAndOwnedBy = (owner: number): Where[] => [
  { owner: { equals: owner } },
  { closedAt: { exists: false } },
]

const dayOf = (value: unknown): string | null =>
  typeof value === 'string' ? value.slice(0, ISO_DAY_LENGTH) : null

interface HeldHolding extends ImportHolding {
  readonly updatedAt: string
}

const openHoldings = async (
  req: PayloadRequest,
  owner: number,
): Promise<readonly HeldHolding[]> => {
  const rows = await findOwnRows(
    req,
    'holdings',
    { and: openAndOwnedBy(owner) },
    {
      account: true,
      costBasis: true,
      kind: true,
      manualValue: true,
      name: true,
      quantity: true,
      symbol: true,
      updatedAt: true,
      valuation: true,
    },
  )
  return rows.flatMap((row) => {
    const id = asFiniteNumber(row['id'])
    return id === undefined
      ? []
      : [
          {
            id,
            name: String(row['name'] ?? ''),
            symbol: row['valuation'] === 'price-feed' ? String(row['symbol'] ?? '') : null,
            kind: HOLDING_KINDS.find((kind) => kind === row['kind']) ?? 'other',
            accountId: ownerIdOf(row['account']),
            quantity: asFiniteNumber(row['quantity']) ?? 0,
            costBasis: moneyOf(row['costBasis']),
            manualValue: moneyOf(row['manualValue']),
            valuedOn: dayOf(asRecord(row['manualValue'])?.['asOf']),
            updatedAt: String(row['updatedAt']),
          },
        ]
  })
}

const symbolRefused = ({ row, name, symbol }: ImportLine): ImportLine => ({
  row,
  name,
  symbol,
  action: 'problem',
  problem: 'symbol',
})

const newSymbolsIn = (plan: ImportPlan): readonly string[] => [
  ...new Set(
    plan.lines.flatMap((line) =>
      line.action === 'create' && line.symbol !== null && wellFormedSymbol(line.symbol)
        ? [line.symbol]
        : [],
    ),
  ),
]

/** The plan with each new symbol looked up, so that a misspelt one shows before anything is saved. */
const withSymbolsChecked = async (
  req: PayloadRequest,
  plan: ImportPlan,
  symbols: readonly string[],
): Promise<ImportPlan> => {
  const verdicts = await checkSymbolsTogether(req, symbols, SYMBOL_CHECKS_MS)
  const lines = plan.lines.map((line): ImportLine => {
    if (line.action !== 'create' || line.symbol === null) {
      return line
    }
    const verdict = verdicts.get(line.symbol) ?? 'unknown'
    if (verdict === 'unknown') {
      return symbolRefused(line)
    }
    return verdict === 'resolved' ? line : { ...line, unchecked: true }
  })
  return { ...plan, lines }
}

const createdFrom = (row: ImportRow, account: number | null, owner: number) => ({
  owner,
  account,
  kind: importKind(row),
  name: row.name,
  lifecycle: 'active' as const,
  quantity: row.quantity ?? 1,
  ...(row.costBasis === null ? {} : { costBasis: row.costBasis }),
  ...(row.closedOn === undefined ? {} : { closedAt: `${row.closedOn}T00:00:00.000Z` }),
  ...(row.symbol === null
    ? { valuation: 'manual' as const, manualValue: datedNow(row.manualValue) }
    : { valuation: 'price-feed' as const, symbol: row.symbol }),
})

const datedNow = (money: ImportMoney | null) =>
  money === null ? {} : { ...money, asOf: new Date().toISOString() }

const changedTo = ({ quantity, costBasis, manualValue, valuedOn }: ImportChanges) => ({
  ...(quantity === undefined ? {} : { quantity: quantity.to }),
  ...(costBasis === undefined ? {} : { costBasis: costBasis.to }),
  ...(manualValue === undefined ? {} : { manualValue: datedNow(manualValue.to) }),
  ...(valuedOn === undefined ? {} : { manualValue: { asOf: new Date().toISOString() } }),
})

const failureOf = (req: PayloadRequest, error: unknown): string => {
  if (error instanceof APIError && error.status === CONFLICT) {
    return CHANGED_MEANWHILE
  }
  if (error instanceof APIError && error.status < SERVER_ERROR) {
    const details = (asArray(asRecord(error.data)?.['errors']) ?? []).flatMap((entry) => {
      const message = asRecord(entry)?.['message']
      return typeof message === 'string' ? [message] : []
    })
    return details.length === 0 ? error.message : details.join(' ')
  }
  req.payload.logger.error({ msg: 'an imported row could not be saved', err: error })
  return NOT_SAVED
}

interface Import {
  readonly account: number | null
  readonly owner: number
  /** Names this preview, so that a save sent twice at once creates each holding once. */
  readonly previewId: string
  readonly held: readonly HeldHolding[]
}

const update = async (
  req: PayloadRequest,
  { held }: Import,
  { holdingId, changes }: Extract<ImportLine, { action: 'update' }>,
): Promise<number> => {
  const planned = held.find((holding) => holding.id === holdingId)
  if (planned !== undefined) {
    claimVersion(req, 'holdings', holdingId, planned.updatedAt)
  }
  await req.payload.update({
    collection: 'holdings',
    data: changedTo(changes),
    depth: 0,
    id: holdingId,
    overrideAccess: false,
    req,
  })
  return holdingId
}

const create = async (
  req: PayloadRequest,
  { account, owner, previewId }: Import,
  { row, holding }: Extract<ImportLine, { action: 'create' }>,
): Promise<number> => {
  const requestId = `${previewId}:${row}`
  try {
    const saved = await req.payload.create({
      collection: 'holdings',
      data: { ...createdFrom(holding, account, owner), requestId },
      depth: 0,
      overrideAccess: false,
      req,
    })
    return saved.id
  } catch (error) {
    // The same save sent twice breaks the (owner, requestId) unique index on the second row.
    const [twin] = await findOwnRows(
      req,
      'holdings',
      { and: [{ owner: { equals: owner } }, { requestId: { equals: requestId } }] },
      { requestId: true },
    )
    const id = asFiniteNumber(twin?.['id'])
    if (id === undefined) {
      throw error
    }
    return id
  }
}

// One after another: the count of open holdings is checked on each save.
const saveAll = async (
  req: PayloadRequest,
  into: Import,
  lines: readonly ImportLine[],
): Promise<readonly ImportOutcome[]> => {
  const until = Date.now() + SAVES_MS
  const outcomes: ImportOutcome[] = []
  for (const line of lines) {
    if (line.action !== 'create' && line.action !== 'update') {
      continue
    }
    const { row } = line
    if (Date.now() > until) {
      outcomes.push({ row, failure: OUT_OF_TIME })
      continue
    }
    try {
      const saving = line.action === 'create' ? create(req, into, line) : update(req, into, line)
      outcomes.push({ row, holdingId: await saving })
    } catch (error) {
      outcomes.push({ row, failure: failureOf(req, error) })
    }
  }
  return outcomes
}

interface Preview {
  readonly previewId: string
  readonly today: string
}

const isoDay = (at: number): string => new Date(at).toISOString().slice(0, ISO_DAY_LENGTH)

/** A preview shown just before midnight is still saved after it, with the day it was made on. */
const previewOf = (sentKey: string | null): Preview => {
  const now = Date.now()
  const today = isoDay(now)
  const [previewId, day] = sentKey?.split('.') ?? []
  return {
    previewId: previewId ?? crypto.randomUUID(),
    today: day === isoDay(now - DAY_MS) ? day : today,
  }
}

/**
 * Names a plan: the preview it was shown in, and what it would do. A price source that answers on
 * one call and not on the other changes nothing, unless it changes which rows are saved.
 */
const planKeyFor = async (
  { previewId, today }: Preview,
  account: number | null,
  lines: readonly ImportLine[],
): Promise<string> => {
  const saved = lines.map((line) =>
    line.action === 'create' ? { ...line, unchecked: undefined } : line,
  )
  return `${previewId}.${today}.${await sha256Hex(JSON.stringify([previewId, today, account, saved]))}`
}

const accountIn = (value: unknown): number | null | undefined => {
  if (value === null || value === undefined) {
    return null
  }
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined
}

/**
 * Compares a list of positions with one account, and saves the difference when the caller sends
 * back the key of the plan it was shown. The plan is made again on that call, so what is saved is
 * what was previewed, and an import that is repeated finds nothing left to do.
 */
const importHoldings: Endpoint = {
  path: '/import',
  method: 'post',
  handler: async (req) => {
    const writer = writerOf(req)
    if (writer instanceof Response) {
      return writer
    }
    await addDataAndFileToRequest(req)
    const asked = asRecord(req.data) ?? {}
    const rows = asArray(asked['rows']) ?? []
    const account = accountIn(asked['accountId'])
    if (rows.length === 0 || rows.length > MAX_IMPORT_ROWS) {
      return refusal(ROWS_REFUSAL, BAD_REQUEST)
    }
    if (account === undefined) {
      return refusal(NO_ACCOUNT, NOT_FOUND)
    }
    const refused = await accountRefusal(req, writer.id, account)
    if (refused !== null) {
      return refused
    }
    if (!(await withinImports(writer.id, 1))) {
      return refusal(TOO_MANY, TOO_MANY_REQUESTS)
    }

    const held = await openHoldings(req, writer.id)
    const sentKey = typeof asked['planKey'] === 'string' ? asked['planKey'] : null
    const preview = previewOf(sentKey)
    const planned = planImport(rows.map(readImportRow), held, account, preview.today)
    const symbols = newSymbolsIn(planned)
    if (!(await withinImports(writer.id, Math.floor(symbols.length / SYMBOLS_PER_CALL)))) {
      return refusal(TOO_MANY, TOO_MANY_REQUESTS)
    }
    const plan = await withSymbolsChecked(req, planned, symbols)
    const planKey = await planKeyFor(preview, account, plan.lines)
    if (sentKey !== null && sentKey !== planKey) {
      return refusal(CHANGED, CONFLICT)
    }
    const answer: ImportAnswer = {
      ...plan,
      planKey,
      outcomes:
        sentKey === null
          ? null
          : await saveAll(
              req,
              { account, owner: writer.id, previewId: preview.previewId, held },
              plan.lines,
            ),
    }
    return Response.json(answer)
  },
}

export { failureOf, importHoldings, TOO_MANY, TOO_MANY_REQUESTS, withinImports, writerOf }
