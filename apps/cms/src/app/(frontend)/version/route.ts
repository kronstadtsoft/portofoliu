import { getCloudflareContext } from '@opennextjs/cloudflare'
import { versionResponse } from '@portfolio/shared'

export function GET(): Response {
  return versionResponse(getCloudflareContext().env.DEPLOYED_COMMIT)
}
