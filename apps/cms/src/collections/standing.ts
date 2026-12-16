import type { User } from '../payload-types'

type Standing = Partial<Pick<User, '_verified' | 'role' | 'status'>>

const usable = (user: Standing | undefined): boolean =>
  user?._verified === true && user.status === 'active' && user.role !== 'agent'

const becameUsable = (doc: Standing, previous: Standing | undefined): boolean =>
  usable(doc) && !usable(previous)

export { becameUsable }
