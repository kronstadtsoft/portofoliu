import { cloudflareContext } from '../lib/context'
import { searchInstruments } from '../lib/instruments.server'
import { requireActiveUser } from '../lib/session.server'
import type { Route } from './+types/holdings.find'

/** The search box of the new-holding form reads this. */
export async function loader({ request, context }: Route.LoaderArgs): Promise<Response> {
  const { env } = context.get(cloudflareContext)
  const user = await requireActiveUser(env, request)
  const typed = new URL(request.url).searchParams.get('q') ?? ''
  const { status, body } = await searchInstruments(env, user.id, typed, request.signal)
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}
