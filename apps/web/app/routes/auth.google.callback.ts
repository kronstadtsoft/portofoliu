import { cloudflareContext } from '../lib/context'
import { finishSocialOAuth } from '../lib/social-routes.server'
import type { Route } from './+types/auth.google.callback'

export function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  const url = new URL(request.url)
  return finishSocialOAuth('google', request, env, {
    code: url.searchParams.get('code'),
    stateParam: url.searchParams.get('state'),
    errorParam: url.searchParams.get('error'),
  })
}
