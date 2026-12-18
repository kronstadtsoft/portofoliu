import {
  ALERT_RULES,
  type AlertRule,
  type CurrencyCode,
  effectiveValuation,
  RESEARCH_STATUSES,
  type ResearchStatus,
  textFromLexical,
} from '@portfolio/shared'
import type { KeyedCms } from './cms'
import { asCurrency, type Listed, listed } from './docs'
import { asArray, asFlag, asIsoDate, asNumber, asRecord, asRelationId, asText } from './json'
import { pageParams, type Window } from './shape'

const proseOf = (doc: unknown): string | null => textFromLexical(doc) || null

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

interface IntrinsicValue {
  readonly valuePerShare: number
  readonly currency: CurrencyCode | null
  readonly asOf: string | null
  readonly method: string | null
}

interface ResearchDoc {
  readonly id: number
  readonly company: string
  readonly ticker: string | null
  readonly quoteSymbol: string | null
  readonly status: ResearchStatus
  readonly description: string | null
  readonly intrinsicValue: IntrinsicValue | null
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

const toIntrinsicValue = (value: unknown): IntrinsicValue | null => {
  const record = asRecord(value)
  const valuePerShare = asNumber(record?.['valuePerShare'])

  return valuePerShare === null
    ? null
    : {
        valuePerShare,
        currency: asCurrency(record?.['currency']),
        asOf: asIsoDate(record?.['asOf']),
        method: asText(record?.['method']),
      }
}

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
      intrinsicValue: toIntrinsicValue(record['intrinsicValue']),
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
  window: Window,
  status: ResearchStatus | null,
): Promise<Listed<ResearchDoc>> =>
  listed(
    cms,
    '/api/research',
    {
      ...(status === null ? {} : { 'where[status][equals]': status }),
      ...pageParams(window),
      sort: 'company,id',
    },
    toResearch,
  )

const notedScenarios = (value: unknown) =>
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
            note: asText(record['note']),
          },
        ]
  })

const checklistOf = (value: unknown) =>
  asArray(value).flatMap((entry) => {
    const record = asRecord(entry)
    const label = asText(record?.['label'])

    return record === null || label === null
      ? []
      : [{ label, checked: asFlag(record['checked']), note: asText(record['note']) }]
  })

const updatesOf = (value: unknown) =>
  asArray(value).flatMap((entry) => {
    const record = asRecord(entry)
    const note = asText(record?.['note'])

    return record === null || note === null
      ? []
      : [
          {
            date: asIsoDate(record['date']),
            note,
            priceAtUpdate: asNumber(record['priceAtUpdate']),
          },
        ]
  })

/** Everything one note holds. The member's own words sit apart, under memberText. */
const toResearchDetail = (record: Record<string, unknown>) =>
  toResearch(record).map((summary) => {
    const intrinsic = asRecord(record['intrinsicValue'])
    const expected = asRecord(record['expectedReturn'])

    return {
      ...summary,
      intrinsicValue:
        summary.intrinsicValue === null
          ? null
          : { ...summary.intrinsicValue, notes: asText(intrinsic?.['notes']) },
      revisionReason: asText(record['revisionReason']),
      scenarios: notedScenarios(record['scenarios']),
      expectedReturn:
        expected === null
          ? null
          : {
              annualizedPct: asNumber(expected['annualizedPct']),
              horizonYears: asNumber(expected['horizonYears']),
              notes: asText(expected['notes']),
            },
      checklist: checklistOf(record['checklistItems']),
      updates: updatesOf(record['updates']),
      memberText: {
        thesis: proseOf(record['thesis']),
        bullCase: proseOf(record['bullCase']),
        bearCase: proseOf(record['bearCase']),
      },
    }
  })

const readResearchNote = async (cms: KeyedCms, id: number) =>
  toResearchDetail(asRecord(await cms.read(`/api/research/${id}?depth=0`)) ?? {})[0] ?? null

const listAlerts = (cms: KeyedCms, limit: number): Promise<Listed<AlertDoc>> =>
  listed(cms, '/api/alerts', { limit: String(limit), sort: '-lastFiredAt' }, toAlert)

const listAlertEvents = (cms: KeyedCms, limit: number): Promise<Listed<AlertEventDoc>> =>
  listed(cms, '/api/alert-events', { limit: String(limit), sort: '-firedAt' }, toAlertEvent)

export {
  listAlertEvents,
  listAlerts,
  listResearch,
  readResearchNote,
  toAlert,
  toResearch,
  toResearchDetail,
}
