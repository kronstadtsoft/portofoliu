import { bindingMissing, chunks, describeError, ERASURE_LEDGER_PREFIX } from '@portfolio/shared'
import {
  APIError,
  type CollectionBeforeDeleteHook,
  type Endpoint,
  type PayloadRequest,
} from 'payload'
import { machineReach } from '../access/surface'
import { FORBIDDEN, NOT_ALLOWED, refusal } from '../auth/mintKey'
import type { BucketSource } from '../env'
import type { User } from '../payload-types'

interface LedgerEntry {
  readonly userId: number
  readonly createdAt: string
}

interface ReplayFailure {
  readonly userId: number
  readonly error: string
}

const SYSTEM_ERASURE = 'systemErasure'

const REPLAY_BATCH = 10

const ID_QUERY_CHUNK = 90

const MULTI_STATUS = 207

const SERVICE_UNAVAILABLE = 503

const LEDGER_WRITE_FAILED_LOG = 'account erasure could not record itself in the erasure ledger'

const LEDGER_WRITE_REFUSAL =
  'This account could not be deleted right now, because the deletion could not be recorded. ' +
  'Nothing was removed. Try again in a few minutes.'

const LEDGER_UNBOUND_LOG = bindingMissing(
  'ERASURE_LEDGER',
  'r2_buckets',
  'this erasure was not recorded and a restored backup would bring the account back',
)

// The creation time travels with the id because ids come back: SQLite reuses the highest rowid
// once it is deleted, and a restore rolls the sequence back with the rows. A later signup can
// hold an erased account's id, and must never be erased for it.
const ledgerKey = (entry: LedgerEntry): string =>
  `${ERASURE_LEDGER_PREFIX}${entry.userId}/${entry.createdAt}`

const parseLedgerKey = (key: string): LedgerEntry | null => {
  if (!key.startsWith(ERASURE_LEDGER_PREFIX)) {
    return null
  }

  const rest = key.slice(ERASURE_LEDGER_PREFIX.length)
  const slash = rest.indexOf('/')

  if (slash <= 0) {
    return null
  }

  const userId = Number(rest.slice(0, slash))
  const createdAt = rest.slice(slash + 1)

  if (!Number.isSafeInteger(userId) || userId <= 0 || createdAt === '') {
    return null
  }

  return { createdAt, userId }
}

const recordErasure =
  (ledger: BucketSource): CollectionBeforeDeleteHook =>
  async ({ id, req }) => {
    const bucket = ledger()

    if (bucket === 'off-worker') {
      return
    }

    const doomed = (await req.payload.findByID({
      collection: 'users',
      depth: 0,
      disableErrors: true,
      id,
      overrideAccess: true,
      req,
    })) as User | null

    if (doomed === null) {
      return
    }

    const key = ledgerKey({ createdAt: doomed.createdAt, userId: doomed.id })

    if (bucket === 'unbound') {
      req.payload.logger.error({ msg: LEDGER_UNBOUND_LOG, key, userId: id })
      throw new APIError(LEDGER_WRITE_REFUSAL, SERVICE_UNAVAILABLE)
    }

    // Fail closed: an erasure that is not in the ledger would come back with the next restore,
    // so no D1 row is touched until the record is durable.
    try {
      await bucket.put(key, '')
    } catch (error) {
      req.payload.logger.error({
        msg: LEDGER_WRITE_FAILED_LOG,
        err: describeError(error),
        key,
        userId: id,
      })
      throw new APIError(LEDGER_WRITE_REFUSAL, SERVICE_UNAVAILABLE)
    }
  }

const readLedger = async (bucket: R2Bucket): Promise<readonly LedgerEntry[]> => {
  const entries: LedgerEntry[] = []
  let cursor: string | undefined

  do {
    const page = await bucket.list({
      prefix: ERASURE_LEDGER_PREFIX,
      ...(cursor === undefined ? {} : { cursor }),
    })

    for (const object of page.objects) {
      const entry = parseLedgerKey(object.key)

      if (entry !== null) {
        entries.push(entry)
      }
    }

    cursor = page.truncated ? page.cursor : undefined
  } while (cursor !== undefined)

  return entries
}

const resurrected = async (
  entries: readonly LedgerEntry[],
  req: PayloadRequest,
): Promise<readonly number[]> => {
  const erased = new Set(entries.map((entry) => `${entry.userId}/${entry.createdAt}`))
  const ids = [...new Set(entries.map((entry) => entry.userId))]
  const found: number[] = []

  for (const chunk of chunks(ids, ID_QUERY_CHUNK)) {
    const { docs } = await req.payload.find({
      collection: 'users',
      depth: 0,
      overrideAccess: true,
      pagination: false,
      req,
      select: { createdAt: true },
      where: { id: { in: chunk } },
    })

    for (const doc of docs) {
      if (erased.has(`${doc.id}/${doc.createdAt}`)) {
        found.push(doc.id)
      }
    }
  }

  return found
}

// Called daily by portfolio-prices, and by hand straight after a restore. Each erasure costs
// dozens of D1 queries, so one call erases at most REPLAY_BATCH accounts and reports the rest.
const replayErasures = (ledger: BucketSource): Endpoint => ({
  path: '/erasure-ledger/replay',
  method: 'post',
  handler: async (req) => {
    if (!machineReach(req.user)) {
      return refusal(NOT_ALLOWED, FORBIDDEN)
    }

    const bucket = ledger()

    if (typeof bucket === 'string') {
      return refusal(LEDGER_UNBOUND_LOG, SERVICE_UNAVAILABLE)
    }

    const entries = await readLedger(bucket)
    const due = await resurrected(entries, req)
    const batch = due.slice(0, REPLAY_BATCH)
    const erased: number[] = []
    const failed: ReplayFailure[] = []

    for (const userId of batch) {
      try {
        await req.payload.delete({
          collection: 'users',
          context: { [SYSTEM_ERASURE]: true },
          id: userId,
          overrideAccess: true,
          req,
        })
        erased.push(userId)
      } catch (error) {
        failed.push({ error: describeError(error), userId })
      }
    }

    if (erased.length > 0 || failed.length > 0) {
      req.payload.logger.error({
        msg: 'the erasure ledger named accounts that were back in the database',
        erased,
        failed,
        remaining: due.length - batch.length,
      })
    }

    return Response.json(
      { checked: entries.length, erased, failed, remaining: due.length - batch.length },
      { status: failed.length > 0 ? MULTI_STATUS : 200 },
    )
  },
})

export {
  LEDGER_WRITE_FAILED_LOG,
  LEDGER_WRITE_REFUSAL,
  parseLedgerKey,
  recordErasure,
  replayErasures,
  SYSTEM_ERASURE,
}
