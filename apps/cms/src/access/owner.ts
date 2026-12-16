import type { Access, FieldAccess } from 'payload'
import type { User } from '../payload-types'
import { authedByKey } from './apiKey'

type Actor = Partial<Pick<User, 'id' | 'role' | 'status'>> | null | undefined

const isActive = (user: Actor): boolean => user?.status === 'active'

const isOwner = (user: Actor): boolean =>
  user?.role === 'owner' && isActive(user) && !authedByKey(user)

const isPrivileged = (user: Actor): boolean =>
  (user?.role === 'owner' || user?.role === 'agent') && isActive(user) && !authedByKey(user)

const owner: Access = ({ req }) => isOwner(req.user)

const ownerField: FieldAccess = ({ req }) => isOwner(req.user)

const machineField: FieldAccess = ({ req }) => isPrivileged(req.user)

const selfRows = (id: number | string | undefined) =>
  id === undefined ? false : { id: { equals: id } }

const ownerOrSelf: Access = ({ req }) => (isOwner(req.user) ? true : selfRows(req.user?.id))

const isHuman = (user: Actor): boolean =>
  isActive(user) && user?.role !== 'agent' && !authedByKey(user)

const ownerOrHumanSelf: Access = ({ req }) => {
  if (isOwner(req.user)) {
    return true
  }
  return isHuman(req.user) ? selfRows(req.user?.id) : false
}

const mayEraseAccount = (user: Actor, id: number | string): boolean =>
  isOwner(user) || (isHuman(user) && String(user?.id) === String(id))

const privilegedOrSelf: Access = ({ req }) =>
  isPrivileged(req.user) ? true : selfRows(req.user?.id)

const selfField: FieldAccess = ({ id, req }) =>
  req.user !== null && id !== undefined && req.user.id === id

export type { Actor }
export {
  isHuman,
  isOwner,
  isPrivileged,
  machineField,
  mayEraseAccount,
  owner,
  ownerField,
  ownerOrHumanSelf,
  ownerOrSelf,
  privilegedOrSelf,
  selfField,
}
