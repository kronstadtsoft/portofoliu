import { freshNonce } from '@portfolio/shared'
import { cloudflareContext } from '../lib/context'
import { documentPolicy, FRAME_POLICY_HEADER } from '../lib/frame.server'
import { humanCheckPage } from '../lib/human-check.server'
import { turnstileSiteKey } from '../lib/turnstile.server'
import type { Route } from './+types/human-check'

const UNCONFIGURED = 503

/** The human check on its own, for the mobile app's sign-in. It takes no input and sets no cookie. */
export function loader({ request, context }: Route.LoaderArgs): Response {
  const siteKey = turnstileSiteKey(context.get(cloudflareContext).env)
  if (siteKey === null) {
    return new Response('The human check is not configured.', { status: UNCONFIGURED })
  }
  const url = new URL(request.url)
  const nonce = freshNonce()
  const theme = url.searchParams.get('theme') === 'dark' ? 'dark' : 'light'
  return new Response(humanCheckPage({ siteKey, nonce, theme }), {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      [FRAME_POLICY_HEADER]: documentPolicy(nonce, url.pathname),
    },
  })
}
