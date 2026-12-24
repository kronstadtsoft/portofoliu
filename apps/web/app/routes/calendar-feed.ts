import { isFeedToken } from '@portfolio/shared'
import { feedEvents, icsOf } from '../lib/calendar-feed'
import { postJson } from '../lib/cms.server'
import { cloudflareContext } from '../lib/context'
import { NOINDEX, ROBOTS_TAG_HEADER } from '../lib/indexing'
import type { Route } from './+types/calendar-feed'

const EXTENSION = '.ics'

const NOT_FOUND = 404

const UNAVAILABLE = 503

const RETRY_SECONDS = '900'

const HEADERS = {
  'Cache-Control': 'private, no-store',
  [ROBOTS_TAG_HEADER]: NOINDEX,
  'X-Content-Type-Options': 'nosniff',
}

const plain = (text: string, status: number, headers: Record<string, string> = {}): Response =>
  new Response(text, { status, headers: { ...HEADERS, ...headers } })

/** Read by calendar apps, which sign in with nothing but the secret in the address. */
export async function loader({ params, context }: Route.LoaderArgs): Promise<Response> {
  const { file } = params
  const token = file.endsWith(EXTENSION) ? file.slice(0, -EXTENSION.length) : ''
  if (!isFeedToken(token)) {
    return plain('No calendar has that link.', NOT_FOUND)
  }
  const { env } = context.get(cloudflareContext)
  const answer = await postJson(env, '/api/user-settings/calendar-feed/read', { token }).catch(
    () => null,
  )
  if (answer?.status === NOT_FOUND) {
    return plain('No calendar has that link.', NOT_FOUND)
  }
  // A calendar app that gets an error keeps the events it has, and one that gets none drops them.
  if (answer === null || !answer.ok) {
    return plain('The calendar cannot be read just now.', UNAVAILABLE, {
      'Retry-After': RETRY_SECONDS,
    })
  }
  return new Response(icsOf(feedEvents(await answer.json())), {
    headers: { ...HEADERS, 'Content-Type': 'text/calendar; charset=utf-8' },
  })
}
