import { connectNext } from '@portfolio/shared'
import { redirect } from 'react-router'
import { completeSignup, isDeadLink, login } from '../lib/cms-auth.server'
import { readConsentAsk } from '../lib/connect.server'
import { cloudflareContext } from '../lib/context'
import {
  clearedSignupTokenCookie,
  sessionCookie,
  signupTokenFromCookie,
} from '../lib/cookies.server'
import { guardPublicForm } from '../lib/guard.server'
import type { Route } from './+types/verify.complete'

const withClearedLink = { headers: { 'Set-Cookie': clearedSignupTokenCookie() } }

export function loader() {
  throw redirect('/verify')
}

// Back to the assistant that sent the person here, while its request is still good; once it has
// expired, to the page that explains how to start the connection again.
async function landing(env: Env, url: URL, next: string | null): Promise<string> {
  if (next === null) {
    return '/?saved=joined'
  }
  const ask = await readConsentAsk(env, new URL(next, url), new Date())
  return ask === null ? '/assistant?ask=expired' : next
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const url = new URL(request.url)
  const next = connectNext(url.searchParams.get('next'))
  const back = (key: string, value: string) => {
    const query = new URLSearchParams({ [key]: value })
    if (next !== null) {
      query.set('next', next)
    }
    return `/verify?${query.toString()}`
  }
  const guard = await guardPublicForm(env, request, {
    action: 'complete-signup',
    binding: 'RECOVERY_LIMITER',
    challenge: false,
  })
  if (!guard.ok) {
    throw redirect(back('problem', 'unavailable'))
  }
  const token = signupTokenFromCookie(request)
  const password = String(guard.form.get('password') ?? '')
  const confirmation = String(guard.form.get('confirmation') ?? '')
  const name = String(guard.form.get('name') ?? '').trim()

  if (token === null) {
    throw redirect(back('link', 'invalid'))
  }
  if (password !== confirmation) {
    throw redirect(back('problem', 'mismatch'))
  }

  const completed = await completeSignup(env, { token, password, name })
  if (!completed.ok) {
    if (isDeadLink(completed.reason)) {
      throw redirect(back('link', completed.reason), withClearedLink)
    }
    throw redirect(back('problem', completed.reason))
  }

  const signedIn = await login(env, completed.email, password)
  if (!signedIn.ok) {
    throw redirect('/login', withClearedLink)
  }
  const headers = new Headers()
  headers.append('Set-Cookie', sessionCookie(signedIn.token, signedIn.exp))
  headers.append('Set-Cookie', clearedSignupTokenCookie())
  throw redirect(await landing(env, url, next), { headers })
}
