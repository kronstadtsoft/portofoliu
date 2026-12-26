export const TURNSTILE_FIELD = 'cf-turnstile-response'

export const TURNSTILE_SCRIPT_URL =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

export type TurnstileAction = 'forgot-password' | 'login' | 'resend-verification' | 'signup'
