import {
  asRecord,
  connectionExpiryCutoff,
  MEMBER_ALERT_QUOTA,
  SUPPORT_ADDRESS,
  type TenantCollectionSlug,
} from '@portfolio/shared'
import type {
  CollectionBeforeChangeHook,
  CollectionBeforeValidateHook,
  PayloadRequest,
  Where,
} from 'payload'
import { APIError } from 'payload'
import { type Actor, isOwner, isPrivileged } from '../access/owner'
import { countOwnRows, findOwnRows } from '../fields/owner'

const QUOTA_EXEMPT_COLLECTIONS = [
  'snapshots',
  'user-settings',
  'alert-events',
  'api-key-usage',
  'calendar-links',
  'two-step',
  'push-devices',
] as const satisfies readonly TenantCollectionSlug[]

type QuotaCollection = Exclude<TenantCollectionSlug, (typeof QUOTA_EXEMPT_COLLECTIONS)[number]>

const MEMBER_DOCUMENT_QUOTAS: Record<QuotaCollection, number> = {
  accounts: 20,
  alerts: MEMBER_ALERT_QUOTA,
  'api-keys': 10,
  artifacts: 50,
  'checklist-templates': 20,
  events: 500,
  holdings: 300,
  policies: 20,
  research: 200,
  tags: 100,
  transactions: 10_000,
}

const MEMBER_RESEARCH_QUOTE_SYMBOLS = 100

const MEGABYTE = 1_048_576

const MEMBER_STORAGE_BYTES = 200 * MEGABYTE

const MEMBER_UPLOAD_BYTES = 25 * MEGABYTE

const OWNER_CEILING_FACTOR = 10

const MEMBER_CEILING_FACTOR = 1

const NOUNS: Record<QuotaCollection, string> = {
  accounts: 'accounts',
  alerts: 'price alerts',
  'api-keys': 'API keys',
  artifacts: 'documents',
  'checklist-templates': 'checklist templates',
  events: 'calendar entries',
  holdings: 'holdings',
  policies: 'policy documents',
  research: 'research notes',
  tags: 'tags',
  transactions: 'transactions',
}

const megabytes = (bytes: number): string => `${Math.round(bytes / MEGABYTE)} MB`

const raiseAdvice = (factor: number): string =>
  factor === MEMBER_CEILING_FACTOR
    ? `write to ${SUPPORT_ADDRESS} to ask for a higher limit.`
    : 'raise the limit in the quota hook and redeploy.'

// Rows a member keeps as history, closed holdings and notes marked passed, do not count toward
// the quota: closing what was really owned must never lock a member out. They count toward a
// total cap of HISTORY_FACTOR times the quota instead, so the table stays bounded.
const HISTORY_FACTOR = 3

type HistoryCollection = 'holdings' | 'research'

interface History {
  readonly live: Where
  readonly isLive: (row: Record<string, unknown>) => boolean
  readonly noun: string
  readonly advice: string
}

const HISTORY: Record<HistoryCollection, History> = {
  holdings: {
    live: { closedAt: { exists: false } },
    isLive: (row) => row['closedAt'] === null || row['closedAt'] === undefined,
    noun: 'open holdings',
    advice: 'Close or delete one you no longer hold',
  },
  research: {
    live: { status: { not_equals: 'passed' } },
    isLive: (row) => row['status'] !== 'passed',
    noun: 'research notes not marked passed',
    advice: 'Mark one as passed, or delete one',
  },
}

const keepsHistory = (collection: QuotaCollection): collection is HistoryCollection =>
  collection in HISTORY

const countMessage = (collection: QuotaCollection, ceiling: number, factor: number): string =>
  keepsHistory(collection)
    ? `You have reached the limit of ${ceiling} ${HISTORY[collection].noun} in your ledger. ` +
      `${HISTORY[collection].advice}, or ${raiseAdvice(factor)}`
    : `You have reached the limit of ${ceiling} ${NOUNS[collection]} in your ledger. ` +
      `Delete something you no longer need, or ${raiseAdvice(factor)}`

const totalMessage = (collection: HistoryCollection, ceiling: number, factor: number): string =>
  `Your ledger keeps ${ceiling} ${NOUNS[collection]}, counting closed and passed ones, which ` +
  `is the most it can hold. Delete ones you no longer need to keep, or ${raiseAdvice(factor)}`

interface QuotaBound {
  readonly owner: number
  readonly factor: number
}

const exemptFromQuota = (user: Actor): boolean => isPrivileged(user) && !isOwner(user)

const ceilingFactor = (user: Actor): number =>
  user?.role === 'owner' ? OWNER_CEILING_FACTOR : MEMBER_CEILING_FACTOR

const boundByQuota = (req: PayloadRequest): QuotaBound | null => {
  const { user } = req
  if (user === null || exemptFromQuota(user)) {
    return null
  }
  return typeof user.id === 'number' ? { owner: user.id, factor: ceilingFactor(user) } : null
}

const ownedCount = (
  req: PayloadRequest,
  collection: QuotaCollection,
  owner: number,
  only?: Where,
): Promise<number> =>
  countOwnRows(
    req,
    collection,
    only === undefined
      ? { owner: { equals: owner } }
      : { and: [{ owner: { equals: owner } }, only] },
  )

// Set by a caller that creates a row it will replace older rows with straight after (an MCP
// reconnect mints the new key before it retires the old one), so the swap fits at the quota.
const QUOTA_RETIRING_ROWS = 'quotaRetiringRows'

const retiringRows = (req: PayloadRequest): number => {
  const retiring: unknown = req.context[QUOTA_RETIRING_ROWS]
  return typeof retiring === 'number' && Number.isSafeInteger(retiring) && retiring > 0
    ? retiring
    : 0
}

const capHistoryRows = async (
  collection: HistoryCollection,
  req: PayloadRequest,
  bound: QuotaBound,
  creating: boolean,
  becomesLive: boolean,
): Promise<void> => {
  const ceiling = MEMBER_DOCUMENT_QUOTAS[collection] * bound.factor
  const [live, total] = await Promise.all([
    becomesLive ? ownedCount(req, collection, bound.owner, HISTORY[collection].live) : 0,
    creating ? ownedCount(req, collection, bound.owner) : 0,
  ])
  if (becomesLive && live >= ceiling) {
    throw new APIError(countMessage(collection, ceiling, bound.factor), 400)
  }
  if (creating && total >= ceiling * HISTORY_FACTOR) {
    throw new APIError(totalMessage(collection, ceiling * HISTORY_FACTOR, bound.factor), 400)
  }
}

const liveApiKeysWhere = (now: Date): Where => ({
  or: [
    { grantTxn: { exists: false } },
    { createdAt: { greater_than: connectionExpiryCutoff(now) } },
  ],
})

const capDocuments =
  (collection: QuotaCollection): CollectionBeforeValidateHook =>
  async ({ data, operation, originalDoc, req }) => {
    const bound = operation === 'create' || operation === 'update' ? boundByQuota(req) : null
    if (bound === null) {
      return data
    }
    if (keepsHistory(collection)) {
      const { isLive } = HISTORY[collection]
      const before = asRecord(originalDoc) ?? {}
      const after = { ...before, ...asRecord(data) }
      const creating = operation === 'create'
      const becomesLive = isLive(after) && (creating || !isLive(before))
      await capHistoryRows(collection, req, bound, creating, becomesLive)
      return data
    }
    if (operation !== 'create') {
      return data
    }
    const ceiling = MEMBER_DOCUMENT_QUOTAS[collection] * bound.factor
    const only = collection === 'api-keys' ? liveApiKeysWhere(new Date()) : undefined
    const owned = await ownedCount(req, collection, bound.owner, only)
    if (owned - retiringRows(req) >= ceiling) {
      throw new APIError(countMessage(collection, ceiling, bound.factor), 400)
    }
    return data
  }

const trimmedText = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

const quoteSymbolCap = async (req: PayloadRequest, bound: QuotaBound): Promise<number> => {
  const rows = await findOwnRows(
    req,
    'user-settings',
    { owner: { equals: bound.owner } },
    { researchQuoteSymbolCap: true },
  )
  const configured = rows[0]?.['researchQuoteSymbolCap']
  return typeof configured === 'number' && configured > 0
    ? configured
    : MEMBER_RESEARCH_QUOTE_SYMBOLS * bound.factor
}

const capQuoteSymbols: CollectionBeforeValidateHook = async ({ data, originalDoc, req }) => {
  if (data === undefined || !('quoteSymbol' in data)) {
    return data
  }
  const wanted = trimmedText(data['quoteSymbol'])
  const normalised = { ...data, quoteSymbol: wanted === '' ? null : wanted }
  const bound = boundByQuota(req)
  const existing = trimmedText(originalDoc?.['quoteSymbol'])
  if (bound === null || wanted === '' || existing !== '') {
    return normalised
  }
  const [watched, cap] = await Promise.all([
    countOwnRows(req, 'research', {
      and: [{ owner: { equals: bound.owner } }, { quoteSymbol: { exists: true } }],
    }),
    quoteSymbolCap(req, bound),
  ])
  if (watched >= cap) {
    throw new APIError(
      `You are already pricing ${cap} research notes, which is as many as one ledger can watch. ` +
        `Clear the quote symbol on one you no longer follow, or ${raiseAdvice(bound.factor)}`,
      400,
    )
  }
  return normalised
}

const UNREADABLE_SIZE = 'That file reports a size that cannot be right. Upload it again.'

// A size the request declares is only a claim: anything but a finite, non-negative whole number
// is refused rather than read as zero, so a forged size can never shrink what the quota counts.
const claimedSize = (req: PayloadRequest, data: unknown): unknown =>
  req.file === undefined ? (data as { filesize?: unknown } | null)?.filesize : req.file.size

const incomingBytes = (req: PayloadRequest, data: unknown): number => {
  const size = claimedSize(req, data)
  if (typeof size === 'number' && Number.isFinite(size) && size >= 0) {
    return size
  }
  if (size === undefined || size === null) {
    return 0
  }
  throw new APIError(UNREADABLE_SIZE, 400)
}

const storedBytes = async (
  req: PayloadRequest,
  owner: number,
  replacing: number | string | null,
): Promise<number> => {
  const docs = await findOwnRows(
    req,
    'artifacts',
    replacing === null
      ? { owner: { equals: owner } }
      : { and: [{ owner: { equals: owner } }, { id: { not_equals: replacing } }] },
    { filesize: true },
  )
  return docs.reduce((total, doc) => {
    const size = doc['filesize']
    return total + (typeof size === 'number' && Number.isFinite(size) && size > 0 ? size : 0)
  }, 0)
}

const replacedRow = (operation: string, originalDoc: unknown): number | string | null => {
  if (operation !== 'update') {
    return null
  }
  const id = (originalDoc as { id?: unknown } | null | undefined)?.id
  return typeof id === 'number' || typeof id === 'string' ? id : null
}

const capUploadedBytes: CollectionBeforeChangeHook = async ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  const bound = boundByQuota(req)
  if (bound === null) {
    return data
  }
  // An update with no new file keeps the stored one, whose metadata pinStoredFileMetadata has
  // already restored, so it moves no bytes and nothing it declares is believed.
  if (operation === 'update' && req.file === undefined) {
    return data
  }
  const incoming = incomingBytes(req, data)
  const replacing = replacedRow(operation, originalDoc)
  if (incoming > MEMBER_UPLOAD_BYTES) {
    throw new APIError(
      `That file is larger than ${megabytes(MEMBER_UPLOAD_BYTES)}, which is the most one ` +
        'upload can be.',
      400,
    )
  }
  const ceiling = MEMBER_STORAGE_BYTES * bound.factor
  if ((await storedBytes(req, bound.owner, replacing)) + incoming > ceiling) {
    throw new APIError(
      `Your documents already take up close to ${megabytes(ceiling)}, which is ` +
        `all the space your ledger has. Delete something you no longer need, or ${raiseAdvice(bound.factor)}`,
      400,
    )
  }
  return data
}

export {
  capDocuments,
  capQuoteSymbols,
  capUploadedBytes,
  HISTORY_FACTOR,
  MEMBER_CEILING_FACTOR,
  MEMBER_DOCUMENT_QUOTAS,
  MEMBER_RESEARCH_QUOTE_SYMBOLS,
  MEMBER_STORAGE_BYTES,
  MEMBER_UPLOAD_BYTES,
  OWNER_CEILING_FACTOR,
  QUOTA_EXEMPT_COLLECTIONS,
  QUOTA_RETIRING_ROWS,
  UNREADABLE_SIZE,
}
