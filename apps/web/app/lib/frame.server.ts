export const FRAME_POLICY_HEADER = 'Content-Security-Policy'

export const FRAME_OPTIONS_HEADER = 'X-Frame-Options'

export const FRAME_POLICY = "frame-ancestors 'none'"

export const FRAME_OPTIONS = 'DENY'

const DEFAULT_POLICY = `base-uri 'self'; object-src 'none'; ${FRAME_POLICY}`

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
  return response
}
