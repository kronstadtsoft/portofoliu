import type { AlertRule } from './alerts'
import { driftText } from './drift'
import type { LabelLocale } from './exposureText'

/** What a fired alert says, with its numbers as text, since the sentence is kept as it was sent. */
export interface FiredAlert {
  readonly rule: AlertRule
  readonly symbol: string
  readonly price: string
  readonly currency: string
  /** The price that was crossed, or the signed percentage that was moved. */
  readonly value?: string
}

const at = ({ price, currency }: FiredAlert): string => `at ${price} ${currency}`

const SENTENCES: Record<AlertRule, (fired: FiredAlert) => string> = {
  'enters-buy-zone': (fired) => `${fired.symbol} entered the buy zone ${at(fired)}`,
  'crosses-above': (fired) => `${fired.symbol} crossed above ${fired.value} ${at(fired)}`,
  'crosses-below': (fired) => `${fired.symbol} crossed below ${fired.value} ${at(fired)}`,
  'day-move-exceeds-pct': (fired) =>
    `${fired.symbol} moved ${fired.value}% from the previous close, ${at(fired)}`,
}

/** As `toFixed` writes a number, and never so long that it would read back as infinite. */
const NUMBER = '\\d{1,21}(?:\\.\\d+)?'

const AT = `at (?<price>${NUMBER}) (?<currency>[A-Z]{3})$`

const PATTERNS: readonly (readonly [AlertRule, RegExp])[] = [
  ['enters-buy-zone', new RegExp(`^(?<symbol>\\S+) entered the buy zone ${AT}`)],
  ['crosses-above', new RegExp(`^(?<symbol>\\S+) crossed above (?<value>${NUMBER}) ${AT}`)],
  ['crosses-below', new RegExp(`^(?<symbol>\\S+) crossed below (?<value>${NUMBER}) ${AT}`)],
  [
    'day-move-exceeds-pct',
    new RegExp(`^(?<symbol>\\S+) moved (?<value>[+-]?${NUMBER})% from the previous close, ${AT}`),
  ],
]

export const firedSentence = (fired: FiredAlert): string => SENTENCES[fired.rule](fired)

/**
 * The parts of a stored sentence, so that the phone can say it in Romanian. Null for one that
 * was written another way, which is then shown as it is.
 */
export const readFiredSentence = (sentence: string): FiredAlert | null => {
  for (const [rule, pattern] of PATTERNS) {
    const { symbol, price, currency, value } = pattern.exec(sentence)?.groups ?? {}
    if (symbol !== undefined && price !== undefined && currency !== undefined) {
      return { rule, symbol, price, currency, ...(value === undefined ? {} : { value }) }
    }
  }
  return null
}

type Sentence = (fired: { symbol: string; value: string; price: string }) => string

/** What the phone says, in its app and in a notification. */
const PHONE_SENTENCES: Record<LabelLocale, Record<AlertRule, Sentence>> = {
  en: {
    'enters-buy-zone': ({ symbol, price }) => `${symbol} entered the buy zone, at ${price}`,
    'crosses-above': ({ symbol, value, price }) => `${symbol} crossed above ${value}, at ${price}`,
    'crosses-below': ({ symbol, value, price }) => `${symbol} crossed below ${value}, at ${price}`,
    'day-move-exceeds-pct': ({ symbol, value, price }) =>
      `${symbol} moved ${value}% from the previous close, at ${price}`,
  },
  ro: {
    'enters-buy-zone': ({ symbol, price }) =>
      `${symbol} a intrat în zona de cumpărare, la ${price}`,
    'crosses-above': ({ symbol, value, price }) => `${symbol} a urcat peste ${value}, la ${price}`,
    'crosses-below': ({ symbol, value, price }) => `${symbol} a scăzut sub ${value}, la ${price}`,
    'day-move-exceeds-pct': ({ symbol, value, price }) =>
      `${symbol} s-a mișcat cu ${value}% față de închiderea precedentă, la ${price}`,
  },
}

/** Enough places for the price of a coin or a penny stock. */
const PRICE_PLACES = 8

/** A number of a stored sentence with the places it was written with: 64.80, and not 64.8. */
export const firedNumber = (written: string, tag: string): string => {
  const places = Math.min(written.split('.')[1]?.length ?? 0, PRICE_PLACES)
  return Number(written).toLocaleString(tag, {
    minimumFractionDigits: places,
    maximumFractionDigits: places,
  })
}

const TAGS: Record<LabelLocale, string> = { en: 'en-IE', ro: 'ro-RO' }

/** A stored sentence in the language of the phone, or as it is when it was written another way. */
export const firedText = (message: string, locale: LabelLocale): string => {
  const fired = readFiredSentence(message)
  if (fired === null) {
    return driftText(message, locale) ?? message
  }
  const tag = TAGS[locale]
  const value = fired.value ?? '0'
  return PHONE_SENTENCES[locale][fired.rule]({
    symbol: fired.symbol,
    price: `${firedNumber(fired.price, tag)}\u00A0${fired.currency}`,
    value: `${fired.rule === 'day-move-exceeds-pct' && Number(value) > 0 ? '+' : ''}${firedNumber(value, tag)}`,
  })
}
