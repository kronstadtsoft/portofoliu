import { STRICT_TRANSPORT, STRICT_TRANSPORT_HEADER } from '@portfolio/shared'

export const FRAME_POLICY_HEADER = 'Content-Security-Policy'

export const FRAME_OPTIONS_HEADER = 'X-Frame-Options'

export const FRAME_POLICY = "frame-ancestors 'none'"

export const FRAME_OPTIONS = 'DENY'

const DEFAULT_POLICY = `base-uri 'self'; object-src 'none'; ${FRAME_POLICY}`

// Approving an assistant's connection posts here, and the answer redirects to the assistant's
// own callback, often on localhost. Browsers apply form-action to every hop of that redirect.
const CONSENT_PATH = /^\/connect\/?$/i

const CONSENT_FORM_ACTION = "form-action 'self' https: http://127.0.0.1:* http://localhost:*"

// `https:` and 'unsafe-inline' only matter to browsers without CSP 3; any browser that knows
// 'strict-dynamic' ignores both and runs nothing but the nonced scripts and what they load
// (the route chunks, and Turnstile, which components/turnstile.tsx adds by hand).
export function documentPolicy(nonce: string, pathname: string): string {
  return [
    "default-src 'none'",
    `script-src 'nonce-${nonce}' 'strict-dynamic' https: 'unsafe-inline'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    // The worker that reads a PDF in the import pages.
    "worker-src 'self'",
    'frame-src https://challenges.cloudflare.com',
    "manifest-src 'self'",
    CONSENT_PATH.test(pathname) ? CONSENT_FORM_ACTION : "form-action 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    FRAME_POLICY,
  ].join('; ')
}

// An assistant's sign-in window may pass through these pages, and its last page reports back to
// the window that opened it, which a same-origin opener policy anywhere in the chain would cut.
const OPENER_CHAIN_PATH =
  /^\/(?:connect|login|signup|mobile-auth|auth\/(?:apple|google))(?:\/|\.data$|$)/i

// Native HTML form posts under `no-referrer` make Chromium emit `Origin: null`, tripping the
// worker-level CSRF guard on unhydrated submissions; `same-origin` still strips Referer on every
// cross-origin link while keeping `Origin` intact for same-origin forms. Artifacts never post
// forms and keep strict `no-referrer`.
const ARTIFACT_PATH = /^\/artifacts(?:\/|\.data$|$)/i

const AUTH_FORM_PATH = /^\/(?:connect|verify|reset-password)(?:\/|\.data$|$)/i

function withFramePolicy(policy: string): string {
  const directives = policy
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
  const index = directives.findIndex((part) => /^frame-ancestors(?:\s|$)/i.test(part))
  if (index === -1) {
    directives.push(FRAME_POLICY)
  } else {
    directives[index] = FRAME_POLICY
  }
  return directives.join('; ')
}

export function denyFraming(response: Response): Response {
  const existing = response.headers.get(FRAME_POLICY_HEADER)
  response.headers.set(
    FRAME_POLICY_HEADER,
    existing ? existing.split(',').map(withFramePolicy).join(', ') : DEFAULT_POLICY,
  )
  response.headers.set(FRAME_OPTIONS_HEADER, FRAME_OPTIONS)
  return response
}

function referrerPolicyFor(pathname: string): string {
  if (ARTIFACT_PATH.test(pathname)) {
    return 'no-referrer'
  }
  if (AUTH_FORM_PATH.test(pathname)) {
    return 'same-origin'
  }
  return 'strict-origin-when-cross-origin'
}

export function secureResponse(request: Request, response: Response): Response {
  const { headers } = denyFraming(response)
  headers.set('X-Content-Type-Options', 'nosniff')
  if (!headers.has('Permissions-Policy')) {
    headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  }
  if (!headers.has('Referrer-Policy')) {
    headers.set('Referrer-Policy', referrerPolicyFor(new URL(request.url).pathname))
  }
  if (!headers.has('Cache-Control')) {
    headers.set('Cache-Control', 'private, no-store')
  }
  headers.set(STRICT_TRANSPORT_HEADER, STRICT_TRANSPORT)
  const { pathname } = new URL(request.url)
  if (!OPENER_CHAIN_PATH.test(pathname)) {
    headers.set('Cross-Origin-Opener-Policy', 'same-origin')
  }
  return response
}
