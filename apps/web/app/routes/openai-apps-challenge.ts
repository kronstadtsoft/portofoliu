import { cloudflareContext } from '../lib/context'
import type { Route } from './+types/openai-apps-challenge'

export function loader({ context }: Route.LoaderArgs): Response {
  const challenge = context.get(cloudflareContext).env.OPENAI_APPS_CHALLENGE?.trim()

  if (challenge === undefined || challenge === '') {
    return new Response('Not found', { status: 404 })
  }

  return new Response(challenge, {
    status: 200,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}
