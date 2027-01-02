import { cookieValue } from '../lib/cookie-value'

export const LANGUAGES = ['en', 'ro'] as const

export type Language = (typeof LANGUAGES)[number]

export const LANGUAGE_NAMES: Record<Language, string> = { en: 'English', ro: 'Română' }

export const LANGUAGE_COOKIE = '__Host-lang'

/** In an address, as in `/welcome?lang=ro`: for the links that change the language, and for a
 * search engine, which has no cookie and may name no language. */
export const LANGUAGE_PARAM = 'lang'

export const isLanguage = (value: unknown): value is Language =>
  LANGUAGES.includes(value as Language)

export const toLanguage = (value: unknown): Language => (isLanguage(value) ? value : 'en')

/** The one of our languages that a browser asks for first. */
const preferred = (accepted: string | null): Language => {
  const asked = (accepted ?? '').split(',').map((part, at) => {
    const [tag = '', ...rest] = part.trim().toLowerCase().split(';')
    const weight = rest.map((one) => one.trim()).find((one) => one.startsWith('q='))
    const quality = weight === undefined ? 1 : Number(weight.slice('q='.length))
    return { code: tag.split('-')[0], quality: Number.isFinite(quality) ? quality : 0, at }
  })
  const [first] = asked
    .filter(({ code, quality }) => isLanguage(code) && quality > 0)
    .sort((left, right) => right.quality - left.quality || left.at - right.at)
  return toLanguage(first?.code)
}

/** The language that a link asks for, or null where the address names none of ours. */
export function askedLanguage(request: Request): Language | null {
  const asked = new URL(request.url).searchParams.get(LANGUAGE_PARAM)
  return isLanguage(asked) ? asked : null
}

export function keptLanguage(request: Request): Language | null {
  const kept = cookieValue(request, LANGUAGE_COOKIE)
  return isLanguage(kept) ? kept : null
}

/**
 * The address without the language in it, for a page that a search engine does not look up. Once
 * the cookie holds the choice, a bookmark or the Back button must not bring an older one back. The phone app keeps no cookie, and iOS drops its
 * sign-in header on a redirect, so the addresses of the app are left as they are.
 */
export function withoutLanguage(request: Request): string | null {
  const address = new URL(request.url)
  if (
    request.method !== 'GET' ||
    askedLanguage(request) === null ||
    address.pathname.startsWith('/api/') ||
    address.pathname.endsWith('.data')
  ) {
    return null
  }
  address.searchParams.delete(LANGUAGE_PARAM)
  return address.toString()
}

/** What the visitor asks for now, or chose before, or else what the browser prefers. */
export const languageOf = (request: Request): Language =>
  askedLanguage(request) ??
  keptLanguage(request) ??
  preferred(request.headers.get('Accept-Language'))

let read: () => Language = () => 'en'

/** Tells this module where the language of the page is kept: per request, or once in a browser. */
export const readLanguageFrom = (reader: () => Language): void => {
  read = reader
}

/** The language of the page being built or shown. */
export const currentLanguage = (): Language => read()
