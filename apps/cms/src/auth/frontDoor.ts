import { FRONT_DOOR_HEADER, secretAccepted } from '@portfolio/shared'
import { frontDoorSecret } from '../env'

const carriesFrontDoorSecret = (headers: Headers): Promise<boolean> =>
  secretAccepted(headers.get(FRONT_DOOR_HEADER) ?? '', frontDoorSecret())

export { carriesFrontDoorSecret }
