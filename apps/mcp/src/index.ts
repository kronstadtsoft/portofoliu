import { getOAuthApi, OAuthProvider } from '@cloudflare/workers-oauth-provider'
import { withStrictTransport } from '@portfolio/shared'
import { guardRegisterRequest, providerOptions } from './provider'
import { retiringRevokedKey } from './revocation'
import { rateLimited } from './throttle'

export { GrantErasure } from './erasure'

const provider = new OAuthProvider(providerOptions)

const answer = async (request: Request, env: Env, ctx: ExecutionContext): Promise<Response> => {
  const limited = await rateLimited(request, env)

  if (limited !== null) {
    return limited
  }

  const guarded = await guardRegisterRequest(request)

  if (guarded instanceof Response) {
    return guarded
  }

  return retiringRevokedKey(guarded, env, getOAuthApi(providerOptions, env), (revoking) =>
    provider.fetch(revoking, env, ctx),
  )
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return withStrictTransport(await answer(request, env, ctx))
  },
}
