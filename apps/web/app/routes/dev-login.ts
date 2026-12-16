import { redirect } from 'react-router'
import { login } from '../lib/cms-auth.server'
import { cloudflareContext } from '../lib/context'
import { sessionCookie } from '../lib/cookies.server'
import type { Route } from './+types/dev-login'

export async function loader({ context }: Route.LoaderArgs) {
  if (!import.meta.env.DEV) {
    throw new Response('Not found', { status: 404 })
  }
  const { env } = context.get(cloudflareContext)
  const email = env.DEV_LOGIN_EMAIL
  const password = env.DEV_LOGIN_PASSWORD
  if (email === undefined || password === undefined) {
    throw new Response('DEV_LOGIN_EMAIL/PASSWORD not set in .dev.vars', { status: 500 })
  }
  const result = await login(env, email, password)
  if (!result.ok) {
    throw new Response(result.message, { status: 401 })
  }
  throw redirect('/', {
    headers: { 'Set-Cookie': sessionCookie(result.token, result.exp) },
  })
}
