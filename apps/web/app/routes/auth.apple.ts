import { cloudflareContext } from '../lib/context'
import { startSocialOAuth } from '../lib/social-routes.server'
import type { Route } from './+types/auth.apple'

export function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  return startSocialOAuth('apple', request, env)
}
