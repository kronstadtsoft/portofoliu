import { APP_SURFACE_HEADER, MEMBER_SURFACE } from '@portfolio/shared'
import { authedByKey } from './apiKey'
import { type Actor, isOwner } from './owner'

interface Surfaced {
  readonly headers?: Headers
  readonly user?: Actor
}

const onMemberSurface = (req: Surfaced): boolean =>
  req.headers?.get(APP_SURFACE_HEADER) === MEMBER_SURFACE

const machineReach = (user: Actor): boolean =>
  user?.role === 'agent' && user.status === 'active' && !authedByKey(user)

const operatorReach = (req: Surfaced): boolean =>
  isOwner(req.user) && !onMemberSurface(req) && !authedByKey(req.user)

const crossTenantReach = (req: Surfaced): boolean => machineReach(req.user) || operatorReach(req)

export type { Surfaced }
export { crossTenantReach, machineReach, onMemberSurface, operatorReach }
