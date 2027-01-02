import { cookieValue } from './cookie-value'

/** `system` follows the device. It is what a browser without a choice gets, so nothing keeps it. */
export const THEMES = ['system', 'light', 'dark'] as const

export type Theme = (typeof THEMES)[number]

export const THEME_COOKIE = '__Host-theme'

/** In an address, as in `/settings?appearance=dark`: for the links that change the colours. */
export const THEME_PARAM = 'appearance'

const isTheme = (value: unknown): value is Theme => THEMES.includes(value as Theme)

export const toTheme = (value: unknown): Theme => (isTheme(value) ? value : 'system')

/** The colours that a link asks for, or null where the address names none of ours. */
export function askedTheme(request: Request): Theme | null {
  const asked = new URL(request.url).searchParams.get(THEME_PARAM)
  return isTheme(asked) ? asked : null
}

export const keptTheme = (request: Request): Theme => toTheme(cookieValue(request, THEME_COOKIE))

let read: () => Theme = () => 'system'

/** Tells this module where the choice for the page is kept: per request, or once in a browser. */
export const readThemeFrom = (reader: () => Theme): void => {
  read = reader
}

/** The colours chosen for the page being built or shown. */
export const currentTheme = (): Theme => read()
