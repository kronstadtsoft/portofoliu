import { redirect } from 'react-router'
import { challengeCookie } from './cookies.server'

function secondStepPath(next: string): string {
  return next === '/' ? '/login/code' : `/login/code?${new URLSearchParams({ next }).toString()}`
}

/** Sends a browser whose first step was right to the page that asks for the code. */
export function toSecondStep(challenge: string, next: string, headers = new Headers()): Response {
  headers.append('Set-Cookie', challengeCookie(challenge))
  return redirect(secondStepPath(next), { status: 303, headers })
}
