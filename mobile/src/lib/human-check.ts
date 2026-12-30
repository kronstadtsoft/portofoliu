import { normalizeOrigin } from './config'

const CHALLENGE_ORIGIN = 'https://challenges.cloudflare.com'

/** The page of the server that shows the human check and nothing else. */
export function humanCheckUrl(origin: string, scheme: 'light' | 'dark'): string {
  return `${normalizeOrigin(origin)}/human-check?theme=${scheme}`
}

function isCheckPage(url: string, checkUrl: string): boolean {
  return url.split(/[?#]/)[0] === checkUrl.split('?')[0]
}

/** Only the check and the frames that Cloudflare draws it in may load; no link leads elsewhere. */
export function mayLoadInCheck(url: string, checkUrl: string): boolean {
  return (
    url === 'about:blank' ||
    url === 'about:srcdoc' ||
    url.startsWith(`${CHALLENGE_ORIGIN}/`) ||
    isCheckPage(url, checkUrl)
  )
}

export type HumanCheckResult =
  | { readonly kind: 'passed'; readonly token: string }
  | { readonly kind: 'failed' }

/**
 * What the page reported, or null for a message from another site. Android names the sender by
 * its origin alone, so the origin is what both platforms can be held to; `mayLoadInCheck` keeps
 * every other page of that origin out of the view.
 */
export function readHumanCheck(
  data: string,
  sender: string,
  checkUrl: string,
): HumanCheckResult | null {
  try {
    if (new URL(sender).origin !== new URL(checkUrl).origin) {
      return null
    }
    const message = JSON.parse(data) as { token?: unknown; failed?: unknown } | null
    if (typeof message?.token === 'string' && message.token !== '') {
      return { kind: 'passed', token: message.token }
    }
    return message?.failed === true ? { kind: 'failed' } : null
  } catch {
    return null
  }
}
