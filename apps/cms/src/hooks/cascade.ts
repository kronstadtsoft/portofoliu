import {
  bindingMissing,
  chunks,
  describeError,
  GRANT_ERASURE_BINDING,
  type GrantErasureRpc,
  MCP_SERVICE_NAME,
  TENANT_COLLECTION_SLUGS,
  type TenantCollectionSlug,
} from '@portfolio/shared'
import {
  APIError,
  type CollectionAfterDeleteHook,
  type CollectionBeforeDeleteHook,
  type CollectionBeforeOperationHook,
  Forbidden,
  type PayloadRequest,
  type Where,
} from 'payload'
import { isOwner, mayEraseAccount } from '../access/owner'
import type { BucketSource, DatabaseReach, GrantErasureReach } from '../env'
import { ownerIdOf } from '../fields/owner'
import type { User } from '../payload-types'
import { recordErasure, SYSTEM_ERASURE } from './erasureLedger'

type AlertSubject = 'research' | 'holding'

type RowId = number | string

interface Survivor {
  readonly collection: TenantCollectionSlug
  readonly rows: number
  readonly ids: readonly RowId[]
}

interface VersionSurvivor {
  readonly collection: VersionedCollection
  readonly versions: number
}

const ERASED_FILES = 'erasedFiles'

const SURVIVOR_ID_CAP = 200

const R2_DELETE_BATCH = 1000

const VERSIONED_COLLECTIONS = [
  'holdings',
  'research',
  'policies',
] as const satisfies readonly TenantCollectionSlug[]

type VersionedCollection = (typeof VERSIONED_COLLECTIONS)[number]

const LAST_OWNER_REFUSAL =
  'This is the only account that can administer this deployment, so it cannot be deleted. ' +
  'Promote another account to owner first.'

const BULK_ERASURE_REFUSAL =
  'Accounts are deleted one at a time. Name a single account id in the path rather than ' +
  'a query that could match several.'

const ERASURE_ORDER = [
  'api-key-usage',
  'api-keys',
  'alert-events',
  'alerts',
  'artifacts',
  'events',
  'snapshots',
  'holdings',
  'research',
  'policies',
  'checklist-templates',
  'tags',
  'accounts',
  'user-settings',
] as const satisfies readonly TenantCollectionSlug[]

const subjectWhere = (field: AlertSubject, id: RowId, owner: number | null): Where => {
  const subject: Where = { [field]: { equals: id } }

  return owner === null ? subject : { and: [{ owner: { equals: owner } }, subject] }
}

const cascadeAlerts =
  (field: AlertSubject): CollectionAfterDeleteHook =>
  async ({ doc, id, req }) => {
    const owner = ownerIdOf((doc as { owner?: unknown } | null)?.owner)

    await req.payload.delete({
      collection: 'alerts',
      depth: 0,
      overrideAccess: true,
      req,
      where: subjectWhere(field, id, owner),
    })

    return doc
  }

const ownedBy = (owner: RowId): Where => ({ owner: { equals: owner } })

const versionOwnedBy = (owner: RowId): Where => ({ 'version.owner': { equals: owner } })

const isVersioned = (collection: TenantCollectionSlug): collection is VersionedCollection =>
  (VERSIONED_COLLECTIONS as readonly TenantCollectionSlug[]).includes(collection)

const otherAdministrators = (id: RowId): Where => ({
  and: [
    { role: { equals: 'owner' } },
    { status: { equals: 'active' } },
    { id: { not_equals: id } },
  ],
})

const refuseForeignErasure: CollectionBeforeDeleteHook = ({ id, req }) => {
  if (req.context[SYSTEM_ERASURE] === true) {
    return
  }

  if (!mayEraseAccount(req.user, id)) {
    throw new Forbidden(req.t)
  }
}

const targetsOneDocument = (args: unknown): boolean => {
  const id = (args as { id?: unknown } | undefined)?.id
  return id !== undefined && id !== null && id !== ''
}

const refuseBulkErasure: CollectionBeforeOperationHook = (hookArgs) => {
  if (hookArgs.operation === 'delete' && !targetsOneDocument(hookArgs.args)) {
    throw new APIError(BULK_ERASURE_REFUSAL, 400)
  }
  return hookArgs.args
}

const refuseLastOwner: CollectionBeforeDeleteHook = async ({ id, req }) => {
  const doomed = (await req.payload.findByID({
    collection: 'users',
    depth: 0,
    disableErrors: true,
    id,
    overrideAccess: true,
    req,
  })) as User | null

  if (!isOwner(doomed)) {
    return
  }

  const { totalDocs } = await req.payload.count({
    collection: 'users',
    overrideAccess: true,
    req,
    where: otherAdministrators(id),
  })

  if (totalDocs === 0) {
    throw new APIError(LAST_OWNER_REFUSAL, 400)
  }
}

const FILES_UNBOUND_LOG = bindingMissing(
  'R2',
  'r2_buckets',
  'the uploaded files of this account were left in the bucket',
)

const erasedFiles = (req: PayloadRequest): readonly string[] => {
  const files = req.context[ERASED_FILES]

  return Array.isArray(files) ? files.filter((name) => typeof name === 'string') : []
}

const ownedFilenames = async (id: RowId, req: PayloadRequest): Promise<readonly string[]> => {
  const { docs } = await req.payload.find({
    collection: 'artifacts',
    depth: 0,
    overrideAccess: true,
    pagination: false,
    req,
    select: { filename: true },
    where: ownedBy(id),
  })

  return docs.flatMap((doc) => (typeof doc.filename === 'string' ? [doc.filename] : []))
}

const removeFiles = async (bucket: R2Bucket, filenames: readonly string[]): Promise<void> => {
  for (const batch of chunks(filenames, R2_DELETE_BATCH)) {
    await bucket.delete([...batch])
  }
}

// Payload's deleteVersions deletes by `id IN (...)`, one bound parameter per version, and D1
// refuses more than 100 — which one member's edit history passes easily.
const eraseVersions = async (database: D1Database, collection: VersionedCollection, id: RowId) =>
  database.prepare(`DELETE FROM "_${collection}_v" WHERE version_owner_id = ?`).bind(id).run()

const attempt = async (
  step: () => Promise<unknown>,
  collection: TenantCollectionSlug,
  id: RowId,
  req: PayloadRequest,
): Promise<void> => {
  try {
    await step()
  } catch (error) {
    req.payload.logger.error({
      msg: 'account erasure could not remove every row of a collection',
      collection,
      err: describeError(error),
      userId: id,
    })
  }
}

const eraseCollection = async (
  collection: TenantCollectionSlug,
  id: RowId,
  req: PayloadRequest,
  db: DatabaseReach,
): Promise<void> => {
  if (isVersioned(collection) && db !== 'off-worker') {
    await attempt(() => eraseVersions(db, collection, id), collection, id, req)
  }

  await attempt(
    () => req.payload.db.deleteMany({ collection, req, where: ownedBy(id) }),
    collection,
    id,
    req,
  )
}

// One statement per table rather than Payload's delete operation, which spends several D1
// queries per row and so cannot erase a full tenant inside the 1000-query invocation limit.
// No collection hook is skipped that an erasure needs: the alert cascade is moot when every
// alert goes too, and the storage plugin's file delete is done here instead.
const eraseTenantRows =
  (files: BucketSource, database: () => DatabaseReach): CollectionBeforeDeleteHook =>
  async ({ id, req }) => {
    let filenames: readonly string[] = []

    try {
      filenames = await ownedFilenames(id, req)
    } catch (error) {
      req.payload.logger.error({
        msg: 'account erasure could not list the uploaded files before removing their rows',
        err: describeError(error),
        userId: id,
      })
    }

    req.context[ERASED_FILES] = filenames
    const db = database()

    for (const collection of ERASURE_ORDER) {
      await eraseCollection(collection, id, req, db)
    }

    if (filenames.length === 0) {
      return
    }

    const bucket = files()

    if (bucket === 'off-worker') {
      return
    }

    if (bucket === 'unbound') {
      req.payload.logger.error({ msg: FILES_UNBOUND_LOG, filenames, userId: id })

      return
    }

    try {
      await removeFiles(bucket, filenames)
    } catch (error) {
      req.payload.logger.error({
        msg: 'account erasure could not remove the uploaded files from R2',
        err: describeError(error),
        filenames,
        userId: id,
      })
    }
  }

const REVOKE_FAILED_LOG = 'could not revoke the OAuth grants held for this account'

const REVOKE_UNBOUND_LOG = bindingMissing(
  GRANT_ERASURE_BINDING,
  'services',
  'the OAuth grants held for this account were left standing',
)

const REVOKE_UNREACHABLE_LOG = `${MCP_SERVICE_NAME} did not answer over the ${GRANT_ERASURE_BINDING} binding, so the OAuth grants held for this account were left standing. The binding is configured, so check that the worker is deployed and healthy.`

// One retry absorbs a transient blip on the service binding; a second failure is reported.
const revokeWithOneRetry = async (rpc: GrantErasureRpc, userId: string): Promise<void> => {
  try {
    await rpc.revokeUserGrants(userId)
  } catch {
    await rpc.revokeUserGrants(userId)
  }
}

// Used by the erasure and by a password change or reset. Refusing would leave the act half
// done, so it finishes in every state and reports instead; false tells the caller the grants
// are still standing, so what it tells the member stays true.
const revokeGrantsOf = async (
  reach: () => GrantErasureReach,
  id: RowId,
  req: PayloadRequest,
): Promise<boolean> => {
  const found = reach()

  if (found === 'off-worker') {
    return true
  }

  if (found === 'unbound') {
    req.payload.logger.error({ msg: REVOKE_UNBOUND_LOG, userId: id })

    return false
  }

  if (found === 'unreachable') {
    req.payload.logger.error({ msg: REVOKE_UNREACHABLE_LOG, userId: id })

    return false
  }

  try {
    await revokeWithOneRetry(found, String(id))
    return true
  } catch (error) {
    req.payload.logger.error({
      msg: REVOKE_FAILED_LOG,
      err: describeError(error),
      userId: id,
    })
    return false
  }
}

const revokeOauthGrants =
  (reach: () => GrantErasureReach): CollectionBeforeDeleteHook =>
  async ({ id, req }) => {
    await revokeGrantsOf(reach, id, req)
  }

const findOwned = async (
  collection: TenantCollectionSlug,
  id: RowId,
  req: PayloadRequest,
): Promise<Survivor> => {
  const { docs, totalDocs } = await req.payload.find({
    collection,
    depth: 0,
    limit: SURVIVOR_ID_CAP,
    overrideAccess: true,
    req,
    where: ownedBy(id),
  })

  return { collection, ids: docs.map((doc) => doc.id), rows: totalDocs }
}

const countOwnedVersions = async (
  collection: VersionedCollection,
  id: RowId,
  req: PayloadRequest,
): Promise<VersionSurvivor> => {
  const { totalDocs } = await req.payload.countVersions({
    collection,
    overrideAccess: true,
    req,
    where: versionOwnedBy(id),
  })

  return { collection, versions: totalDocs }
}

const survivingFiles = async (
  files: BucketSource,
  filenames: readonly string[],
): Promise<readonly string[]> => {
  const bucket = files()

  if (typeof bucket === 'string' || filenames.length === 0) {
    return []
  }

  const found = await Promise.all(filenames.map(async (name) => (await bucket.head(name)) !== null))

  return filenames.filter((_, index) => found[index])
}

const reportSurvivingRows =
  (files: BucketSource): CollectionBeforeDeleteHook =>
  async ({ id, req }) => {
    const [counted, versioned, leftFiles] = await Promise.all([
      Promise.all(TENANT_COLLECTION_SLUGS.map((collection) => findOwned(collection, id, req))),
      Promise.all(
        VERSIONED_COLLECTIONS.map((collection) => countOwnedVersions(collection, id, req)),
      ),
      survivingFiles(files, erasedFiles(req)),
    ])
    const survivors = counted.filter((survivor) => survivor.rows > 0)
    const versions = versioned.filter((survivor) => survivor.versions > 0)

    if (survivors.length > 0 || versions.length > 0 || leftFiles.length > 0) {
      req.payload.logger.error({
        msg: 'account erasure left data behind, which will orphan when the user row goes',
        files: leftFiles,
        idsPerCollection: SURVIVOR_ID_CAP,
        survivors,
        userId: id,
        versions,
      })
    }
  }

interface ErasureStores {
  readonly database: () => DatabaseReach
  readonly files: BucketSource
  readonly grants: () => GrantErasureReach
  readonly ledger: BucketSource
}

// The order is the contract: refusals before anything is touched, the ledger before the rows
// so a failure part-way still leaves a record to replay, and the sweep last.
const erasureChain = (stores: ErasureStores): CollectionBeforeDeleteHook[] => [
  refuseForeignErasure,
  refuseLastOwner,
  recordErasure(stores.ledger),
  eraseTenantRows(stores.files, stores.database),
  revokeOauthGrants(stores.grants),
  reportSurvivingRows(stores.files),
]

export type { AlertSubject }
export {
  cascadeAlerts,
  ERASURE_ORDER,
  eraseTenantRows,
  erasureChain,
  REVOKE_FAILED_LOG,
  REVOKE_UNBOUND_LOG,
  REVOKE_UNREACHABLE_LOG,
  refuseBulkErasure,
  reportSurvivingRows,
  revokeGrantsOf,
  revokeOauthGrants,
  subjectWhere,
}
