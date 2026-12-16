import type { Access, CollectionConfig } from 'payload'
import type { User } from '../payload-types'
import { sessionOnly, writable } from './apiKey'
import { crossTenantReach, machineReach, operatorReach } from './surface'

type Actor =
  | (Pick<User, 'id' | 'role' | 'status'> & Partial<Pick<User, '_verified'>>)
  | null
  | undefined

// A human who signed up and never confirmed the address holds no tenant. Payload's session
// strategy already refuses an unconfirmed account; this also covers any other way in. Rows
// that predate address confirmation carry no flag at all, so only an explicit `false` counts.
const confirmedHuman = (user: Actor): boolean =>
  user?.status === 'active' && user.role !== 'agent' && user._verified !== false

const scopedTo = (user: Actor): number | null => (user && confirmedHuman(user) ? user.id : null)

const ownRows = (user: Actor): false | { owner: { equals: number } } => {
  const id = scopedTo(user)
  return id === null ? false : { owner: { equals: id } }
}

const ownVersionRows = (user: Actor): false | { 'version.owner': { equals: number } } => {
  const id = scopedTo(user)
  return id === null ? false : { 'version.owner': { equals: id } }
}

const isTenantWriter = (user: Actor): boolean => confirmedHuman(user)

const readOwnRows: Access = ({ req }) => (crossTenantReach(req) ? true : ownRows(req.user))

const readOwnVersions: Access = ({ req }) =>
  crossTenantReach(req) ? true : ownVersionRows(req.user)

const writeOwnRows: Access = ({ req }) => (operatorReach(req) ? true : ownRows(req.user))

const writeOwnRowsOrMachine: Access = ({ req }) =>
  crossTenantReach(req) ? true : ownRows(req.user)

const createOwnRow: Access = ({ req }) => isTenantWriter(req.user)

const createOwnRowOrMachine: Access = ({ req }) =>
  isTenantWriter(req.user) || machineReach(req.user)

const tenantAccess: NonNullable<CollectionConfig['access']> = {
  create: writable(createOwnRow),
  read: readOwnRows,
  readVersions: readOwnVersions,
  update: writable(writeOwnRows),
  delete: writable(writeOwnRows),
}

const machineTenantAccess: NonNullable<CollectionConfig['access']> = {
  create: writable(createOwnRowOrMachine),
  read: readOwnRows,
  readVersions: readOwnVersions,
  update: writable(writeOwnRowsOrMachine),
  delete: writable(writeOwnRowsOrMachine),
}

const marketDataAccess: NonNullable<CollectionConfig['access']> = {
  create: writable(({ req }) => crossTenantReach(req)),
  read: ({ req }) => req.user?.status === 'active',
  update: writable(({ req }) => crossTenantReach(req)),
  delete: writable(({ req }) => crossTenantReach(req)),
}

const alertEventAccess: NonNullable<CollectionConfig['access']> = {
  create: writable(({ req }) => crossTenantReach(req)),
  read: readOwnRows,
  readVersions: readOwnVersions,
  update: writable(writeOwnRowsOrMachine),
  delete: writable(writeOwnRowsOrMachine),
}

const settingsAccess: NonNullable<CollectionConfig['access']> = {
  create: writable(({ req }) => operatorReach(req)),
  read: readOwnRows,
  update: writable(writeOwnRows),
  delete: writable(({ req }) => operatorReach(req)),
}

const apiKeyAccess: NonNullable<CollectionConfig['access']> = {
  create: () => false,
  read: sessionOnly(readOwnRows),
  update: () => false,
  delete: sessionOnly(writeOwnRows),
}

const apiKeyUsageAccess: NonNullable<CollectionConfig['access']> = {
  create: () => false,
  read: sessionOnly(readOwnRows),
  update: () => false,
  delete: () => false,
}

export {
  alertEventAccess,
  apiKeyAccess,
  apiKeyUsageAccess,
  isTenantWriter,
  machineTenantAccess,
  marketDataAccess,
  ownRows,
  readOwnRows,
  readOwnVersions,
  settingsAccess,
  tenantAccess,
}
