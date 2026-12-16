const MAX_REDIRECT_URI_LENGTH = 2048

const MAX_DOMAIN_LENGTH = 253

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', '[::1]', 'localhost'])

// biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting ASCII control characters in redirect URIs
const CONTROL_CHAR = /[\u0000-\u001f\u007f-\u009f]/u

const IPV4_LITERAL = /^\d+\.\d+\.\d+\.\d+$/u

const DOMAIN_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u

const ALL_DIGITS = /^\d+$/u

type RedirectUriResult =
  | { readonly ok: true; readonly url: URL; readonly origin: string }
  | { readonly ok: false; readonly reason: string }

const isLoopbackHost = (hostname: string): boolean => LOOPBACK_HOSTS.has(hostname)

const isValidDomain = (hostname: string): boolean => {
  if (
    hostname === '' ||
    hostname.length > MAX_DOMAIN_LENGTH ||
    hostname.startsWith('[') ||
    hostname.includes(':') ||
    hostname.endsWith('.') ||
    IPV4_LITERAL.test(hostname)
  ) {
    return false
  }

  const labels = hostname.split('.')

  if (labels.length < 2) {
    return false
  }

  const tld = labels.at(-1) ?? ''

  if (ALL_DIGITS.test(tld)) {
    return false
  }

  return labels.every((label) => DOMAIN_LABEL.test(label))
}

const validateRedirectUri = (uri: string): RedirectUriResult => {
  if (uri === '' || uri.length > MAX_REDIRECT_URI_LENGTH) {
    return { ok: false, reason: 'redirect_uri is empty or exceeds the maximum length' }
  }

  if (uri !== uri.trim() || CONTROL_CHAR.test(uri)) {
    return { ok: false, reason: 'redirect_uri contains invalid whitespace or control characters' }
  }

  if (uri.includes('#')) {
    return { ok: false, reason: 'redirect_uri must not contain a fragment' }
  }

  let parsed: URL

  try {
    parsed = new URL(uri)
  } catch {
    return { ok: false, reason: 'redirect_uri is not a valid URL' }
  }

  if (parsed.username !== '' || parsed.password !== '') {
    return { ok: false, reason: 'redirect_uri must not contain userinfo' }
  }

  if (parsed.hash !== '') {
    return { ok: false, reason: 'redirect_uri must not contain a fragment' }
  }

  if (parsed.protocol === 'http:') {
    if (!isLoopbackHost(parsed.hostname)) {
      return { ok: false, reason: 'http redirect_uri is only permitted on loopback hosts' }
    }

    return { ok: true, url: parsed, origin: `${parsed.protocol}//${parsed.host}` }
  }

  if (parsed.protocol === 'https:') {
    if (!isLoopbackHost(parsed.hostname) && !isValidDomain(parsed.hostname)) {
      return { ok: false, reason: 'https redirect_uri must use a valid domain or loopback host' }
    }

    return { ok: true, url: parsed, origin: `${parsed.protocol}//${parsed.host}` }
  }

  return { ok: false, reason: 'redirect_uri must use https or loopback http' }
}

export type { RedirectUriResult }
export { isLoopbackHost, MAX_REDIRECT_URI_LENGTH, validateRedirectUri }
