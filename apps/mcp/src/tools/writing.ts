import { z } from 'zod'
import { CmsError, type KeyedCms } from '../cms'
import { asNumber, asRecord, asText, docsOf, query, writtenDoc } from '../json'
import { BadInput } from '../shape'

type Fields = Record<string, unknown>

type Reader<T> = (record: Record<string, unknown>) => readonly T[]

type Extra = (doc: Record<string, unknown> | null) => Record<string, unknown>

interface Creating {
  readonly requestId?: string | undefined
}

interface Updating {
  readonly editedFrom?: string | undefined
}

interface WriteOptions<T> {
  readonly slug: string
  readonly id: number | undefined
  readonly fields: Fields
  readonly read: Reader<T>
  readonly extra?: Extra
  readonly creating?: Creating
  readonly updating?: Updating
  readonly checkedSymbol?: string | null | undefined
}

const BAD_REQUEST = 400

const CONFLICT = 409

const SKEW_MS = 2000

const MAX_REQUEST_ID_LENGTH = 64

const requestIdArg = z
  .string()
  .min(8)
  .max(MAX_REQUEST_ID_LENGTH)
  .regex(/^[A-Za-z0-9._:-]+$/u)
  .optional()
  .describe(
    'A unique id you choose for this create, such as a UUID. Repeating a create with the same ' +
      'requestId returns the row the first attempt made instead of a duplicate, so a create ' +
      'that timed out is safe to send again. Only on creation.',
  )

const NOTHING_EXTRA: Extra = () => ({})

const defined = (fields: Fields): Fields =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))

const unverifiedWarning = (symbol: string): string =>
  `${symbol} could not be confirmed with a quote source when it was saved. It shows ` +
  'missing-price until a refresh prices it. Check the symbol with the member if that persists.'

const rowWithRequestId = async (
  cms: KeyedCms,
  slug: string,
  requestId: string,
): Promise<Record<string, unknown> | null> => {
  const payload = await cms.read(
    `/api/${slug}?${query({ 'where[requestId][equals]': requestId, limit: '1', depth: '0' })}`,
  )

  return docsOf(payload)[0] ?? null
}

const duplicateRequest = (error: unknown): boolean =>
  error instanceof CmsError && error.status === BAD_REQUEST && error.detail.includes('requestId')

// The CMS records a symbol it could not confirm in the price log, during the save itself.
const symbolWarnings = async (
  cms: KeyedCms,
  symbol: string | null | undefined,
  since: Date,
): Promise<readonly string[]> => {
  if (typeof symbol !== 'string' || symbol.trim() === '') {
    return []
  }

  try {
    const payload = await cms.read(
      `/api/price-fetch-log?${query({
        'where[symbol][equals]': symbol.trim(),
        'where[source][equals]': 'cms',
        'where[ok][equals]': 'false',
        'where[at][greater_than_equal]': new Date(since.getTime() - SKEW_MS).toISOString(),
        limit: '1',
        depth: '0',
      })}`,
    )

    return docsOf(payload).length === 0 ? [] : [unverifiedWarning(symbol.trim())]
  } catch {
    return []
  }
}

const created = async (
  cms: KeyedCms,
  slug: string,
  body: Fields,
  requestId: string | undefined,
): Promise<{ doc: Record<string, unknown> | null; repeated: boolean }> => {
  if (requestId === undefined) {
    return { doc: writtenDoc(await cms.create(`/api/${slug}`, body)), repeated: false }
  }

  const earlier = await rowWithRequestId(cms, slug, requestId)

  if (earlier !== null) {
    return { doc: earlier, repeated: true }
  }

  try {
    return {
      doc: writtenDoc(await cms.create(`/api/${slug}`, { ...body, requestId })),
      repeated: false,
    }
  } catch (error) {
    const raced = duplicateRequest(error) ? await rowWithRequestId(cms, slug, requestId) : null

    if (raced === null) {
      throw error
    }

    return { doc: raced, repeated: true }
  }
}

const updated = async (
  cms: KeyedCms,
  path: string,
  body: Fields,
  editedFrom: string | undefined,
): Promise<Record<string, unknown> | null> => {
  try {
    return writtenDoc(await cms.update(path, body, editedFrom))
  } catch (error) {
    if (error instanceof CmsError && error.status === CONFLICT) {
      throw new BadInput(
        'Nothing was saved: this record changed after it was read. Read it again and ' +
          'recompute the change from what it holds now.',
      )
    }

    throw error
  }
}

const write = async <T>(cms: KeyedCms, options: WriteOptions<T>): Promise<unknown> => {
  const { slug, id, read, extra = NOTHING_EXTRA } = options
  const body = defined(options.fields)
  const startedAt = new Date()
  const outcome =
    id === undefined
      ? await created(cms, slug, body, options.creating?.requestId)
      : {
          doc: await updated(cms, `/api/${slug}/${id}`, body, options.updating?.editedFrom),
          repeated: false,
        }
  const mapped = outcome.doc === null ? [] : read(outcome.doc)
  const warnings = outcome.repeated
    ? []
    : await symbolWarnings(cms, options.checkedSymbol, startedAt)

  return {
    saved: true,
    operation: id === undefined ? (outcome.repeated ? 'already-created' : 'created') : 'updated',
    collection: slug,
    doc: mapped[0] ?? null,
    ...(warnings.length === 0 ? {} : { warnings }),
    ...extra(outcome.doc),
  }
}

/** The stamp to edit from when the caller states the quantity it computed its change against. */
const quantityStamp = async (
  cms: KeyedCms,
  id: number,
  expectedQuantity: number,
): Promise<string> => {
  const stored = asRecord(await cms.read(`/api/holdings/${id}?depth=0`))
  const quantity = asNumber(stored?.['quantity'])
  const stamp = asText(stored?.['updatedAt'])

  if (quantity !== expectedQuantity) {
    throw new BadInput(
      `Nothing was saved: holding ${id} now holds ${quantity ?? 'no'} units, not the ` +
        `${expectedQuantity} given as expectedQuantity. Recompute the new quantity from ` +
        `${quantity ?? 0} and send it again.`,
    )
  }

  if (stamp === null) {
    throw new BadInput(`Nothing was saved: holding ${id} could not be read back to check it.`)
  }

  return stamp
}

export type { Extra, Fields, Reader }
export { MAX_REQUEST_ID_LENGTH, quantityStamp, requestIdArg, write }
