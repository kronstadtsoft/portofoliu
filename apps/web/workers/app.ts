import { createRequestHandler, RouterContextProvider, type ServerBuild } from 'react-router'
import { cloudflareContext } from '../app/lib/context'
import { secureResponse } from '../app/lib/frame.server'
import { rejectCrossOrigin } from '../app/lib/guard.server'
import { markUnindexed } from '../app/lib/indexing'

const mode = import.meta.env.MODE

// React Router's generated `virtual:react-router/server-build` module declares
// ServerBuild's optional fields (e.g. `basename`) as required exports typed
// `T | undefined`, which exactOptionalPropertyTypes rejects against `basename?: string`.
// A single assertion on the awaited module is enough; no `unknown` hop needed — both
// branches below share this loader, so the cast still lives in exactly one place.
const loadBuild = () => import('virtual:react-router/server-build') as Promise<ServerBuild>

// `createRequestHandler` re-derives the entire route tree on *every* request when it is
// handed a build function (verified in react-router 8.3.0 server-runtime). Dev needs
// that form — Vite swaps the virtual module out on each HMR update — but in production
// the build is immutable, so resolve it once at module scope and reuse the handler.
const devRequestHandler = mode === 'development' ? createRequestHandler(loadBuild, mode) : undefined

let requestHandler: Promise<ReturnType<typeof createRequestHandler>> | undefined

async function handleRoute(request: Request, context: RouterContextProvider): Promise<Response> {
  if (devRequestHandler) {
    return devRequestHandler(request, context)
  }
  if (requestHandler === undefined) {
    requestHandler = loadBuild().then((build) => createRequestHandler(build, mode))
    requestHandler.catch(() => {
      requestHandler = undefined
    })
  }
  return (await requestHandler)(request, context)
}

export default {
  async fetch(request, env, ctx) {
    const context = new RouterContextProvider()
    context.set(cloudflareContext, { env, ctx })
    const response = rejectCrossOrigin(request) ?? (await handleRoute(request, context))
    return markUnindexed(request, secureResponse(request, response))
  },
} satisfies ExportedHandler<Env>
