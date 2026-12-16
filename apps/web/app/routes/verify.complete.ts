import { redirect } from 'react-router'
import { completeSignup, isDeadLink, login } from '../lib/cms-auth.server'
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

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const guard = await guardPublicForm(env, request, {
    action: 'complete-signup',
    binding: 'RECOVERY_LIMITER',
    challenge: false,
  })
  if (!guard.ok) {
    throw redirect('/verify?problem=unavailable')
  }
  const token = signupTokenFromCookie(request)
  const password = String(guard.form.get('password') ?? '')
  const confirmation = String(guard.form.get('confirmation') ?? '')
  const name = String(guard.form.get('name') ?? '').trim()

  if (token === null) {
    throw redirect('/verify?link=invalid')
  }
  if (password !== confirmation) {
    throw redirect('/verify?problem=mismatch')
  }

  const completed = await completeSignup(env, { token, password, name })
  if (!completed.ok) {
    if (isDeadLink(completed.reason)) {
      throw redirect(`/verify?link=${completed.reason}`, withClearedLink)
    }
    throw redirect(`/verify?problem=${completed.reason}`)
  }

  const signedIn = await login(env, completed.email, password)
  if (!signedIn.ok) {
    throw redirect('/login', withClearedLink)
  }
  const headers = new Headers()
  headers.append('Set-Cookie', sessionCookie(signedIn.token, signedIn.exp))
  headers.append('Set-Cookie', clearedSignupTokenCookie())
  throw redirect('/?saved=joined', { headers })
}
