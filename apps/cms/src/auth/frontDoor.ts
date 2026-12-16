import { FRONT_DOOR_HEADER, MCP_FRONT_DOOR_HEADER, secretAccepted } from '@portfolio/shared'
import { frontDoorSecret, mcpFrontDoorSecret } from '../env'

const carriesFrontDoorSecret = (headers: Headers): Promise<boolean> =>
  secretAccepted(headers.get(FRONT_DOOR_HEADER) ?? '', frontDoorSecret())

const carriesMcpFrontDoorSecret = (headers: Headers): Promise<boolean> =>
  secretAccepted(headers.get(MCP_FRONT_DOOR_HEADER) ?? '', mcpFrontDoorSecret())

export { carriesFrontDoorSecret, carriesMcpFrontDoorSecret }
