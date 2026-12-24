export const HIDE_AMOUNTS_COOKIE = '__Host-hide-amounts'

const YEAR_SECONDS = 365 * 24 * 60 * 60

/**
 * Written by the page itself, so it cannot be `HttpOnly`. It holds the choice and nothing about
 * the member.
 */
export const hideAmountsCookie = (hidden: boolean): string =>
  `${HIDE_AMOUNTS_COOKIE}=1; Path=/; Secure; SameSite=Lax; Max-Age=${hidden ? YEAR_SECONDS : 0}`
