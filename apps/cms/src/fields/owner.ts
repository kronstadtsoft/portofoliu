import type { TenantCollectionSlug } from '@portfolio/shared'
import type {
  CollectionBeforeChangeHook,
  CollectionBeforeValidateHook,
  FilterOptionsProps,
  PayloadRequest,
  RelationshipField,
  SelectType,
  Where,
} from 'payload'
import { ownerField } from '../access/owner'
import { crossTenantReach } from '../access/surface'

const DEFAULT_DESCRIPTION = 'The account this row belongs to. Set on create, never changed after.'

interface OwnerFieldOptions {
  readonly unique?: boolean
  readonly description?: string
}

interface OwnerScope {
  readonly data?: { readonly owner?: unknown } | null | undefined
  readonly originalDoc?: { readonly owner?: unknown } | null | undefined
  readonly req: PayloadRequest
}

const ownedByRequester = ({ req }: FilterOptionsProps): true | Where =>
  crossTenantReach(req) ? true : { owner: { equals: req.user?.id ?? 0 } }

const tenantOwnerField = ({ description, unique }: OwnerFieldOptions = {}): RelationshipField => ({
  name: 'owner',
  type: 'relationship',
  relationTo: 'users',
  required: true,
  index: true,
  ...(unique === true ? { unique: true } : {}),
  defaultValue: ({ user }) => user?.id,
  access: {
    update: ownerField,
  },
  filterOptions: ({ req }: FilterOptionsProps): true | Where =>
    crossTenantReach(req) ? true : { id: { equals: req.user?.id ?? 0 } },
  admin: {
    position: 'sidebar',
    description: description ?? DEFAULT_DESCRIPTION,
  },
})

const stampOwner: CollectionBeforeChangeHook = ({ data, operation, req }) => {
  if (operation !== 'create' || req.user === null) {
    return data
  }
  const named = (data as { owner?: unknown }).owner
  if (crossTenantReach(req) && named !== undefined && named !== null) {
    return data
  }
  return { ...data, owner: req.user.id }
}

const ownerIdOf = (value: unknown): number | null => {
  if (typeof value === 'number') {
    return value
  }
  const id = (value as { id?: unknown } | null)?.id
  return typeof id === 'number' ? id : null
}

const reachesEveryTenant = (req: PayloadRequest): boolean =>
  req.user === null || crossTenantReach(req)

const withoutOwner = (data: object): Record<string, unknown> =>
  Object.fromEntries(Object.entries(data).filter(([key]) => key !== 'owner'))

const normaliseOwner: CollectionBeforeValidateHook = ({ data, originalDoc, req }) => {
  if (data === undefined || reachesEveryTenant(req)) {
    return data
  }
  const held = ownerIdOf((originalDoc as { owner?: unknown } | undefined)?.owner)
  return held === null ? withoutOwner(data) : { ...data, owner: held }
}

const effectiveOwnerId = ({ data, originalDoc, req }: OwnerScope): number | null => {
  if (reachesEveryTenant(req)) {
    return ownerIdOf(data?.owner ?? originalDoc?.owner)
  }
  const requester = typeof req.user?.id === 'number' ? req.user.id : null
  return ownerIdOf(originalDoc?.owner) ?? requester
}

const OWNER_SCOPED_READ = { overrideAccess: true } as const

const countOwnRows = async (
  req: PayloadRequest,
  collection: TenantCollectionSlug,
  where: Where,
): Promise<number> => {
  const { totalDocs } = await req.payload.count({ ...OWNER_SCOPED_READ, collection, req, where })
  return totalDocs
}

// Payload declares every document as an interface, and an interface carries no implicit
// index signature. This mapped type restates the same fields as an object type, which does.
type ByFieldName<T> = { [K in keyof T]: T[K] }

const findOwnRows = async (
  req: PayloadRequest,
  collection: TenantCollectionSlug,
  where: Where,
  select: SelectType,
): Promise<readonly Record<string, unknown>[]> => {
  const { docs } = await req.payload.find({
    ...OWNER_SCOPED_READ,
    collection,
    depth: 0,
    pagination: false,
    req,
    select,
    where,
  })
  const rows: readonly ByFieldName<(typeof docs)[number]>[] = docs
  return rows
}

export {
  countOwnRows,
  effectiveOwnerId,
  findOwnRows,
  normaliseOwner,
  ownedByRequester,
  ownerIdOf,
  reachesEveryTenant,
  stampOwner,
  tenantOwnerField,
}
