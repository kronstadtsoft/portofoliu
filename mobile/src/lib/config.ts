import { WEB_ORIGIN } from '@portfolio/shared'

/** True under Metro dev / development client; false in preview and production release bundles. */
export function isDevRuntime(): boolean {
  return typeof __DEV__ !== 'undefined' && __DEV__
}

/** Release builds talk HTTPS only. Plain HTTP is allowed only during local development. */
export function cleartextAllowed(): boolean {
  return isDevRuntime()
}

const LOCAL_HOST_PATTERNS = [
  /^localhost$/,
  /^127\.0\.0\.1$/,
  /^10\.0\.2\.2$/,
  /^[^.]+\.localhost$/,
  /^192\.168\.\d{1,3}\.\d{1,3}$/,
  /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/,
]

export function isLocalHost(hostname: string): boolean {
  return LOCAL_HOST_PATTERNS.some((pattern) => pattern.test(hostname.toLowerCase()))
}

/**
 * Normalises and validates the Portofoliu server origin.
 * Release builds reject plain `http://` unconditionally.
 */
export function normalizeOrigin(raw: string, allowHttp = cleartextAllowed()): string {
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (trimmed === '') {
    return WEB_ORIGIN
  }
  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
  const candidate = hasScheme ? trimmed : `https://${trimmed}`
  let url: URL
  try {
    url = new URL(candidate)
  } catch {
    throw new Error('Enter a valid server address.')
  }
  if (url.protocol === 'https:') {
    return url.origin
  }
  if (url.protocol === 'http:' && allowHttp && isLocalHost(url.hostname)) {
    return url.origin
  }
  if (url.protocol === 'http:') {
    throw new Error('Portofoliu requires HTTPS for non-local servers.')
  }
  throw new Error('Only HTTPS addresses are supported.')
}

export const DEFAULT_ORIGIN: string = (() => {
  const envOrigin = process.env.EXPO_PUBLIC_API_ORIGIN
  if (!envOrigin) {
    return WEB_ORIGIN
  }
  try {
    return normalizeOrigin(envOrigin)
  } catch {
    return WEB_ORIGIN
  }
})()

export const PRIVACY_URL = `${WEB_ORIGIN}/privacy`
export const TERMS_URL = `${WEB_ORIGIN}/terms`
export const ASSISTANTS_URL = `${WEB_ORIGIN}/assistants`
export const SUPPORT_EMAIL = 'contact@kronstadtsoft.ro'
export const CALLBACK_URI = 'portofoliu://auth-callback'
