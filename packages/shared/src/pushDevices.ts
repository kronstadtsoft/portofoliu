import type { LabelLocale } from './exposureText'

export const PUSH_PLATFORMS = ['ios', 'android'] as const

export type PushPlatform = (typeof PUSH_PLATFORMS)[number]

export const PUSH_LOCALES = ['en', 'ro'] as const satisfies readonly LabelLocale[]

/** A phone that asked for price alerts: where Apple or Google delivers, and in which language. */
export interface PushDevice {
  readonly platform: PushPlatform
  readonly token: string
  readonly locale: LabelLocale
}

const TOKENS: Record<PushPlatform, RegExp> = {
  ios: /^[0-9a-f]{64,200}$/i,
  android: /^[\w:-]{20,1024}$/,
}

const isOneOf = <T extends string>(values: readonly T[], value: unknown): value is T =>
  (values as readonly unknown[]).includes(value)

export const isPushPlatform = (value: unknown): value is PushPlatform =>
  isOneOf(PUSH_PLATFORMS, value)

/** The device in a request or a stored row, or null when a part is missing or malformed. */
export const readPushDevice = (value: unknown): PushDevice | null => {
  const { platform, token, locale } = (value ?? {}) as Record<string, unknown>
  return isPushPlatform(platform) &&
    typeof token === 'string' &&
    TOKENS[platform].test(token) &&
    isOneOf(PUSH_LOCALES, locale)
    ? { platform, token, locale }
    : null
}

/** The Android channel of price alerts, which the app makes and the sender names. */
export const PUSH_ALERT_CHANNEL = 'portofoliu-alerts'

/** The data beside an alert, by which the phone knows what to open. */
export const PUSH_ALERT_SOURCE = 'portofoliu-price-alert'
