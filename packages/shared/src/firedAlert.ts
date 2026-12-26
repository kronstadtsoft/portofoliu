import type { AlertRule } from './alerts'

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
