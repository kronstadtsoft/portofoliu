import {
  ALERT_RULES,
  type AlertRule,
  type CurrencyCode,
  effectiveValuation,
  RESEARCH_STATUSES,
  type ResearchStatus,
} from '@portfolio/shared'
import type { KeyedCms } from './cms'
import { asCurrency, asMoney, type Listed, listed, type Money } from './docs'
import { asArray, asFlag, asIsoDate, asNumber, asRecord, asRelationId, asText } from './json'

interface BuyZone {
  readonly low: number | null
  readonly high: number | null
  readonly currency: CurrencyCode | null
  readonly stale: boolean
  readonly rationale: string | null
}

interface Scenario {
  readonly name: string
  readonly valuePerShare: number | null
  readonly probabilityPct: number | null
}

interface ResearchDoc {
  readonly id: number
  readonly company: string
  readonly ticker: string | null
  readonly quoteSymbol: string | null
  readonly status: ResearchStatus
  readonly description: string | null
  readonly intrinsicValue: Money | null
  readonly effectiveValuePerShare: number | null
  readonly effectiveValueBasis: string | null
  readonly buyZone: BuyZone | null
  readonly scenarios: readonly Scenario[]
  readonly updatedAt: string | null
}

interface AlertDoc {
  readonly id: number
  readonly researchId: number | null
  readonly holdingId: number | null
  readonly rule: AlertRule
  readonly threshold: number | null
  readonly currency: CurrencyCode | null
  readonly active: boolean
  readonly lastFiredAt: string | null
  readonly cooldownHours: number | null
}

interface AlertEventDoc {
  readonly id: number
  readonly alertId: number | null
  readonly firedAt: string | null
  readonly message: string
  readonly price: number | null
  readonly currency: CurrencyCode | null
  readonly acknowledgedAt: string | null
}

const asStatus = (value: unknown): ResearchStatus =>
  RESEARCH_STATUSES.includes(value as ResearchStatus) ? (value as ResearchStatus) : 'watchlist'

const asRule = (value: unknown): AlertRule =>
  ALERT_RULES.includes(value as AlertRule) ? (value as AlertRule) : 'enters-buy-zone'

const toBuyZone = (value: unknown): BuyZone | null => {
  const record = asRecord(value)

  if (record === null) {
    return null
  }

  const low = asNumber(record['low'])
  const high = asNumber(record['high'])

  return low === null && high === null
    ? null
    : {
        low,
        high,
        currency: asCurrency(record['currency']),
        stale: asFlag(record['stale']),
        rationale: asText(record['rationaleNote']),
      }
}

const toScenarios = (value: unknown): readonly Scenario[] =>
  asArray(value).flatMap((entry) => {
    const record = asRecord(entry)
    const name = asText(record?.['name'])

    return record === null || name === null
      ? []
      : [
          {
            name,
            valuePerShare: asNumber(record['valuePerShare']),
            probabilityPct: asNumber(record['probabilityPct']),
          },
        ]
  })

const toResearch = (record: Record<string, unknown>): readonly ResearchDoc[] => {
  const id = asNumber(record['id'])

  if (id === null) {
    return []
  }

  const effective = effectiveValuation(record)

  return [
    {
      id,
      company: asText(record['company']) ?? `Research ${id}`,
      ticker: asText(record['ticker']),
      quoteSymbol: asText(record['quoteSymbol']),
      status: asStatus(record['status']),
      description: asText(record['description']),
      intrinsicValue: asMoney(record['intrinsicValue'], 'valuePerShare'),
      effectiveValuePerShare: effective === null ? null : effective.value,
      effectiveValueBasis: effective === null ? null : effective.basis,
      buyZone: toBuyZone(record['buyZone']),
      scenarios: toScenarios(record['scenarios']),
      updatedAt: asIsoDate(record['updatedAt']),
    },
  ]
}

const toAlert = (record: Record<string, unknown>): readonly AlertDoc[] => {
  const id = asNumber(record['id'])

  return id === null
    ? []
    : [
        {
          id,
          researchId: asRelationId(record['research']),
          holdingId: asRelationId(record['holding']),
          rule: asRule(record['rule']),
          threshold: asNumber(record['threshold']),
          currency: asCurrency(record['currency']),
          active: asFlag(record['active']),
          lastFiredAt: asIsoDate(record['lastFiredAt']),
          cooldownHours: asNumber(record['cooldownHours']),
        },
      ]
}

const toAlertEvent = (record: Record<string, unknown>): readonly AlertEventDoc[] => {
  const id = asNumber(record['id'])
  const message = asText(record['message'])

  return id === null || message === null
    ? []
    : [
        {
          id,
          alertId: asRelationId(record['alert']),
          firedAt: asIsoDate(record['firedAt']),
          message,
          price: asNumber(record['price']),
          currency: asCurrency(record['currency']),
          acknowledgedAt: asIsoDate(record['acknowledgedAt']),
        },
      ]
}

const listResearch = (
  cms: KeyedCms,
  limit: number,
  status: ResearchStatus | null,
): Promise<Listed<ResearchDoc>> =>
  listed(
    cms,
    '/api/research',
    {
      ...(status === null ? {} : { 'where[status][equals]': status }),
      limit: String(limit),
      sort: 'company',
    },
    toResearch,
  )

const listAlerts = (cms: KeyedCms, limit: number): Promise<Listed<AlertDoc>> =>
  listed(cms, '/api/alerts', { limit: String(limit), sort: '-lastFiredAt' }, toAlert)

const listAlertEvents = (cms: KeyedCms, limit: number): Promise<Listed<AlertEventDoc>> =>
  listed(cms, '/api/alert-events', { limit: String(limit), sort: '-firedAt' }, toAlertEvent)

export { listAlertEvents, listAlerts, listResearch, toAlert, toResearch }
