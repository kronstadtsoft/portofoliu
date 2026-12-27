import { redirect } from 'react-router'
import { challengeCookie } from './cookies.server'

export function secondStepPath(next: string): string {
  return next === '/' ? '/login/code' : `/login/code?${new URLSearchParams({ next }).toString()}`
}

export function withChallenge(headers: Headers, challenge: string): Headers {
  headers.append('Set-Cookie', challengeCookie(challenge))
  return headers
}

/** Sends a browser whose first step was right to the page that asks for the code. */
export function toSecondStep(challenge: string, next: string, headers = new Headers()): Response {
  return redirect(secondStepPath(next), { headers: withChallenge(headers, challenge) })
}
