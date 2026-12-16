import { OAuthProvider } from '@cloudflare/workers-oauth-provider'
import { guardRegisterRequest, providerOptions } from './provider'
import { rateLimited } from './throttle'

export { GrantErasure } from './erasure'

const provider = new OAuthProvider(providerOptions)

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const limited = await rateLimited(request, env)

    if (limited !== null) {
      return limited
    }

    const guarded = await guardRegisterRequest(request)

    if (guarded instanceof Response) {
      return guarded
    }

    return provider.fetch(guarded, env, ctx)
  },
}
