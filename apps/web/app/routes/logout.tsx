import { redirect } from 'react-router'
import { revokeCmsSession } from '../lib/cms.server'
import { cloudflareContext } from '../lib/context'
import { clearedSessionCookie } from '../lib/cookies.server'
import type { Route } from './+types/logout'

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  await revokeCmsSession(env, request)
  throw redirect('/login', {
    headers: { 'Set-Cookie': clearedSessionCookie() },
  })
}

export function loader() {
  throw redirect('/login')
}
