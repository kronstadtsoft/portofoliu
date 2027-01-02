import { createRequestHandler, RouterContextProvider, type ServerBuild } from 'react-router'
import { inLanguageOf } from '../app/i18n/language.server'
import { cloudflareContext } from '../app/lib/context'
import {
  clearedSampleCookie,
  hasSampleCookie,
  languageCookie,
  setsSessionCookie,
  themeCookie,
  tokenFromCookie,
} from '../app/lib/cookies.server'
import { secureResponse } from '../app/lib/frame.server'
import { rejectCrossOrigin } from '../app/lib/guard.server'
import { markUnindexed } from '../app/lib/indexing'
import { plainAddress } from '../app/lib/plain-address'
import { slideSession } from '../app/lib/session.server'
import { inThemeOf } from '../app/lib/theme.server'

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
    const rejected = rejectCrossOrigin(request)
    if (rejected !== null) {
      return markUnindexed(request, secureResponse(request, rejected))
    }
    const slid = await slideSession(env, request)
    const context = new RouterContextProvider()
    context.set(cloudflareContext, { env, ctx })
    const plain = plainAddress(request)
    const response =
      plain === null
        ? await inLanguageOf(request, () =>
            inThemeOf(request, () => handleRoute(slid.request, context)),
          )
        : new Response(null, { status: 302, headers: { Location: plain } })
    if (slid.setCookie !== null && !setsSessionCookie(response.headers)) {
      response.headers.append('Set-Cookie', slid.setCookie)
    }
    for (const choice of [languageCookie(request), themeCookie(request)]) {
      if (choice !== null) {
        response.headers.append('Set-Cookie', choice)
      }
    }
    // A session ends the look around in the sample, which would otherwise come back once the
    // session runs out. The request that signs in with Apple does not carry the sample's cookie,
    // so the next one, which carries both, clears it.
    if (
      hasSampleCookie(request) &&
      (tokenFromCookie(request) !== null || setsSessionCookie(response.headers))
    ) {
      response.headers.append('Set-Cookie', clearedSampleCookie())
    }
    return markUnindexed(request, secureResponse(request, response))
  },
} satisfies ExportedHandler<Env>
