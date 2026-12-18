import { freshNonce } from '@portfolio/shared'
import { isbot } from 'isbot'
import { renderToReadableStream } from 'react-dom/server'
import type { EntryContext, RouterContextProvider } from 'react-router'
import { ServerRouter } from 'react-router'
import { documentPolicy, FRAME_POLICY_HEADER } from './lib/frame.server'
import { log } from './lib/log.server'

export const streamTimeout = 5000

// Vite's dev server injects scripts and evaluates modules a nonce cannot cover, so the policy
// that names scripts holds in production builds only.
const ENFORCES_SCRIPT_POLICY = import.meta.env.PROD

export default async function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext,
  _loadContext: RouterContextProvider,
) {
  if (request.method.toUpperCase() === 'HEAD') {
    return new Response(null, { status: responseStatusCode, headers: responseHeaders })
  }

  const nonce = ENFORCES_SCRIPT_POLICY ? freshNonce() : null
  const nonced = nonce === null ? {} : { nonce }
  let status = responseStatusCode
  const body = await renderToReadableStream(
    <ServerRouter context={routerContext} url={request.url} {...nonced} />,
    {
      ...nonced,
      signal: AbortSignal.timeout(streamTimeout + 1000),
      onError(error: unknown) {
        status = 500
        log('error', 'page render failed', { error: String(error) })
      },
    },
  )

  const userAgent = request.headers.get('user-agent')
  if ((userAgent !== null && isbot(userAgent)) || routerContext.isSpaMode) {
    await body.allReady
  }

  responseHeaders.set('Content-Type', 'text/html')
  if (nonce !== null) {
    responseHeaders.set(FRAME_POLICY_HEADER, documentPolicy(nonce, new URL(request.url).pathname))
  }
  return new Response(body, { headers: responseHeaders, status })
}
