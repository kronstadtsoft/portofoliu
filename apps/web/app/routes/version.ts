import { versionResponse } from '@portfolio/shared'
import { cloudflareContext } from '../lib/context'
import type { Route } from './+types/version'

export function loader({ context }: Route.LoaderArgs): Response {
  return versionResponse(context.get(cloudflareContext).env.DEPLOYED_COMMIT)
}
