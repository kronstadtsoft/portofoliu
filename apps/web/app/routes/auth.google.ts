import { cloudflareContext } from '../lib/context'
import { startSocialOAuth } from '../lib/social-routes.server'
import type { Route } from './+types/auth.google'

export function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  return startSocialOAuth('google', request, env)
}
