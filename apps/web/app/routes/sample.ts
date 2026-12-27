import { redirect } from 'react-router'
import { clearedSampleCookie, sampleCookie, tokenFromCookie } from '../lib/cookies.server'
import type { Route } from './+types/sample'

/** Opens the sample ledger. A member has their own, so they go straight to it. */
export function loader({ request }: Route.LoaderArgs) {
  throw redirect('/', {
    headers: tokenFromCookie(request) === null ? { 'Set-Cookie': sampleCookie() } : {},
  })
}

/** Leaves it. */
export function action() {
  throw redirect('/welcome', { headers: { 'Set-Cookie': clearedSampleCookie() } })
}
