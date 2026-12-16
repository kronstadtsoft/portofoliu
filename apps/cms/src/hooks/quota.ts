import { MEMBER_ALERT_QUOTA, type TenantCollectionSlug } from '@portfolio/shared'
import type {
  CollectionBeforeChangeHook,
  CollectionBeforeValidateHook,
  PayloadRequest,
} from 'payload'
import { APIError } from 'payload'
import { type Actor, isOwner, isPrivileged } from '../access/owner'
import { countOwnRows, findOwnRows } from '../fields/owner'

const QUOTA_EXEMPT_COLLECTIONS = [
  'snapshots',
  'user-settings',
  'alert-events',
  'api-key-usage',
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
}

const megabytes = (bytes: number): string => `${Math.round(bytes / MEGABYTE)} MB`

const raiseAdvice = (factor: number): string =>
  factor === MEMBER_CEILING_FACTOR
    ? 'ask the owner to raise the limit.'
    : 'raise the limit in the quota hook and redeploy.'

const countMessage = (collection: QuotaCollection, ceiling: number, factor: number): string =>
  `You have reached the limit of ${ceiling} ${NOUNS[collection]} on ` +
  `this account. Delete something you no longer need, or ${raiseAdvice(factor)}`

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
): Promise<number> => countOwnRows(req, collection, { owner: { equals: owner } })

// Set by a caller that creates a row it will replace older rows with straight after (an MCP
// reconnect mints the new key before it retires the old one), so the swap fits at the quota.
const QUOTA_RETIRING_ROWS = 'quotaRetiringRows'

const retiringRows = (req: PayloadRequest): number => {
  const retiring: unknown = req.context[QUOTA_RETIRING_ROWS]
  return typeof retiring === 'number' && Number.isSafeInteger(retiring) && retiring > 0
    ? retiring
    : 0
}

const capDocuments =
  (collection: QuotaCollection): CollectionBeforeValidateHook =>
  async ({ data, operation, req }) => {
    const bound = operation === 'create' ? boundByQuota(req) : null
    if (bound === null) {
      return data
    }
    const ceiling = MEMBER_DOCUMENT_QUOTAS[collection] * bound.factor
    const owned = await ownedCount(req, collection, bound.owner)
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
      `You are already pricing ${cap} research notes, which is all this account can watch. ` +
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
      `That file is larger than ${megabytes(MEMBER_UPLOAD_BYTES)}, which is the most this ` +
        'account can upload at once.',
      400,
    )
  }
  const ceiling = MEMBER_STORAGE_BYTES * bound.factor
  if ((await storedBytes(req, bound.owner, replacing)) + incoming > ceiling) {
    throw new APIError(
      `Your documents already take up close to ${megabytes(ceiling)}, which is ` +
        `all this account has. Delete something you no longer need, or ${raiseAdvice(bound.factor)}`,
      400,
    )
  }
  return data
}

export {
  capDocuments,
  capQuoteSymbols,
  capUploadedBytes,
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
