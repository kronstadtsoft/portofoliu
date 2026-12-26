import { cloudflareContext } from '../lib/context'
import { handleMobileApi } from '../lib/mobile-api.server'
import type { Route } from './+types/api.mobile.$'

export function loader({ request, params, context }: Route.LoaderArgs): Promise<Response> {
  const { env, ctx } = context.get(cloudflareContext)
  return handleMobileApi(env, request, params['*'] ?? '', ctx)
}

export function action({ request, params, context }: Route.ActionArgs): Promise<Response> {
  const { env, ctx } = context.get(cloudflareContext)
  return handleMobileApi(env, request, params['*'] ?? '', ctx)
}
