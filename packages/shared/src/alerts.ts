export const ALERT_RULES = [
  'enters-buy-zone',
  'crosses-above',
  'crosses-below',
  'day-move-exceeds-pct',
] as const

export type AlertRule = (typeof ALERT_RULES)[number]

export const ALERT_RULE_LABELS: Record<AlertRule, string> = {
  'enters-buy-zone': 'Enters the buy zone',
  'crosses-above': 'Crosses above a price',
  'crosses-below': 'Crosses below a price',
  'day-move-exceeds-pct': 'Moves more than a % from the previous close',
}

export const THRESHOLD_ALERT_RULES = [
  'crosses-above',
  'crosses-below',
  'day-move-exceeds-pct',
] as const satisfies readonly AlertRule[]

export const PRICE_ALERT_RULES = [
  'crosses-above',
  'crosses-below',
] as const satisfies readonly AlertRule[]

export type PriceAlertRule = (typeof PRICE_ALERT_RULES)[number]

export const isPriceAlertRule = (rule: unknown): rule is PriceAlertRule =>
  PRICE_ALERT_RULES.includes(rule as PriceAlertRule)

export const currencyRequiredMessage = (rule: AlertRule): string =>
  `The "${ALERT_RULE_LABELS[rule]}" rule compares a price, so it needs the currency that price is quoted in.`

export const DEFAULT_ALERT_COOLDOWN_HOURS = 168

export const MIN_ALERT_COOLDOWN_HOURS = 1

export const MEMBER_ALERT_QUOTA = 50

export interface AlertSubjectIds {
  readonly research: number | null
  readonly holding: number | null
}

export const ALERTS_ANCHOR = 'alerts'

export const researchAlertsPath = (id: number | string): string =>
  `/research/${id}#${ALERTS_ANCHOR}`

export const holdingAlertsPath = (id: number | string): string =>
  `/holdings/${id}/edit#${ALERTS_ANCHOR}`

export const alertSubjectPath = ({ research, holding }: AlertSubjectIds): string | null => {
  if (research !== null) {
    return researchAlertsPath(research)
  }
  return holding === null ? null : holdingAlertsPath(holding)
}

/** A fired alert the member has not cleared, as the website and the phone app both read it. */
export interface FiredAlertLine {
  readonly id: number
  readonly message: string
  readonly price: number | null
  readonly currency: string
  readonly firedAt: string | null
  /** `firedAt` in English words. The phone writes its own, in the member's language. */
  readonly ago: string
  /** The page that manages the alert, as a path on the website. */
  readonly manageAt: string | null
}
