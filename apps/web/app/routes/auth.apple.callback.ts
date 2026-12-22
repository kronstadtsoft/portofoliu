import { redirect } from 'react-router'
import { cloudflareContext } from '../lib/context'
import { finishSocialOAuth } from '../lib/social-routes.server'
import type { Route } from './+types/auth.apple.callback'

export function loader() {
  return redirect('/login')
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext)
  const form = await request.formData().catch(() => null)
  const field = (name: string): string | null => {
    const val = form?.get(name)
    return typeof val === 'string' && val !== '' ? val : null
  }
  return finishSocialOAuth('apple', request, env, {
    code: field('code'),
    stateParam: field('state'),
    errorParam: field('error'),
    appleUserJson: field('user'),
  })
}
