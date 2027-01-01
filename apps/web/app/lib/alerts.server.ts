import {
  type AlertRule,
  currencyRequiredMessage,
  effectiveValuation,
  holdingAlertsPath,
  isPriceAlertRule,
  MEMBER_ALERT_QUOTA,
  researchAlertsPath,
  THRESHOLD_ALERT_RULES,
} from '@portfolio/shared'
import { phrase, t } from '../i18n/text'
import {
  alertBlockedBecause,
  alertObstacle,
  duplicateAlert,
  duplicateOf,
  type WatchContext,
  zoneAlertLive,
} from './alert-health'
import {
  type AlertBoard,
  type AlertDoc,
  type AlertInbox,
  type AlertLine,
  type AlertSubject,
  type AlertSubjectField,
  alertSentence,
  cooldownPhrase,
  holdingWatchBlockedBecause,
  type InboxLine,
  lastFiredPhrase,
  NO_SYMBOL_TO_WATCH,
  readAlerts,
  readInboxLines,
  subjectNoun,
  totalOf,
  UNREADABLE_INBOX,
  watchBlockedBecause,
  wholeCooldownHours,
  zoneAlertBlockedBecause,
} from './alerts'
import { readBuyZone } from './buy-zone'
import { latestPrices } from './cms-docs.server'
import { asNumber, asRecord, asRelationId, asText, docsOf, query } from './cms-json'
import type { CmsReader } from './cms-read.server'
import { locale } from './formats'
import { currencyOf, numberOf, readForm, textOf } from './ledger-fields'
import { writeDoc } from './ledger-write.server'
import { type FormFailure, failureText } from './payload-errors'
import { requireRow, requireRowId } from './row.server'

const ALERTS_LIMIT = 50

const INBOX_LIMIT = 5

const CLEARED_LIMIT = 20

/** The CMS takes no more ids than this in one query. */
const CLEARED_AT_ONCE = 50

const ALERT_FALLBACK = phrase('That alert was not saved.')

const ACK_FALLBACK = phrase('That alert could not be cleared from the inbox.')

const ACK_ALL_FALLBACK = phrase('Those alerts could not be cleared from the inbox.')

const ZONE_FALLBACK = phrase('That confirmation was not saved.')

const ZONE_NEEDS_NOTE = phrase(
  'A buy zone is written on a research note, so its alert belongs there.',
)

export const ALERT_INTENTS = ['alert-zone', 'alert-threshold', 'alert-pause', 'alert-delete']

export function isAlertIntent(value: unknown): boolean {
  return typeof value === 'string' && ALERT_INTENTS.includes(value)
}

async function alertsOn(cms: CmsReader, subject: AlertSubject): Promise<readonly AlertDoc[]> {
  const body = await cms.read(
    `/api/alerts?${query({
      [`where[${subject.field}][equals]`]: subject.id,
      depth: '0',
      limit: String(ALERTS_LIMIT),
      sort: 'rule',
    })}`,
  )
  return readAlerts(body)
}

const lineOf = (alert: AlertDoc, watch: WatchContext, now: Date): AlertLine => ({
  id: alert.id,
  sentence: alertSentence(alert),
  cooldown: cooldownPhrase(alert.cooldownHours),
  lastFired: lastFiredPhrase(alert.lastFiredAt, now),
  paused: !alert.active,
  warning: alertBlockedBecause(alert, watch),
  rule: alert.rule,
  threshold: alert.threshold,
  currency: alert.currency,
  cooldownHours: wholeCooldownHours(alert.cooldownHours),
  lastFiredAt: alert.lastFiredAt,
  obstacle: alertObstacle(alert, watch),
})

export async function readAlertBoard(
  cms: CmsReader,
  subject: AlertSubject,
  now: Date,
  watch: WatchContext,
  blocked: string | null,
): Promise<AlertBoard> {
  const alerts = await alertsOn(cms, subject)
  return {
    subject: subject.field,
    rows: alerts.map((alert) => lineOf(alert, watch, now)),
    watchingZone: alerts.some((alert) => alert.rule === 'enters-buy-zone'),
    zoneAlertLive: zoneAlertLive(alerts, watch),
    blocked,
    zoneBlocked: zoneAlertBlockedBecause(watch.hasZone),
  }
}

export async function readAlertInbox(
  cms: CmsReader,
  now: Date,
  limit = INBOX_LIMIT,
): Promise<AlertInbox> {
  try {
    const body = await cms.read(
      `/api/alert-events?${query({
        'where[acknowledgedAt][exists]': 'false',
        depth: '1',
        limit: String(limit),
        sort: '-firedAt',
      })}`,
    )
    const rows = readInboxLines(body, now)
    return { rows, more: Math.max(0, totalOf(body, rows.length) - rows.length), unavailable: false }
  } catch {
    return UNREADABLE_INBOX
  }
}

async function readCleared(cms: CmsReader, now: Date): Promise<readonly InboxLine[] | null> {
  try {
    const body = await cms.read(
      `/api/alert-events?${query({
        'where[acknowledgedAt][exists]': 'true',
        depth: '1',
        limit: String(CLEARED_LIMIT),
        sort: '-firedAt',
      })}`,
    )
    return readInboxLines(body, now)
  } catch {
    return null
  }
}

/** A holding or a note with the alerts on it. */
export interface WatchedSubject {
  readonly key: string
  readonly name: string
  /** The place on its page where its alerts are added. */
  readonly to: string
  readonly blocked: string | null
  readonly rows: readonly AlertLine[]
}

export interface AlertsPage {
  readonly inbox: AlertInbox
  /** The latest ones that were cleared, or null when they could not be read. */
  readonly cleared: readonly InboxLine[] | null
  readonly watched: readonly WatchedSubject[]
}

const SUBJECTS = {
  holding: {
    path: '/api/holdings',
    name: 'name',
    symbol: 'symbol',
    to: holdingAlertsPath,
    blocked: holdingWatchBlockedBecause,
  },
  research: {
    path: '/api/research',
    name: 'company',
    symbol: 'quoteSymbol',
    to: researchAlertsPath,
    blocked: (doc: Record<string, unknown>) =>
      watchBlockedBecause(asText(doc['quoteSymbol']) !== null),
  },
} as const

/** The holdings or the notes that alerts are on, by their ids. */
async function subjectsOf(cms: CmsReader, field: AlertSubjectField, ids: readonly number[]) {
  if (ids.length === 0) {
    return []
  }
  const body = await cms.read(
    `${SUBJECTS[field].path}?${query({
      'where[id][in]': ids.join(','),
      depth: '0',
      limit: String(ids.length),
    })}`,
  )
  return docsOf(body).flatMap((doc) => {
    const id = asNumber(doc['id'])
    return id === null ? [] : [{ field, id, doc }]
  })
}

/** Every alert of a member with what it watches, and every one that fired. */
export async function readAlertsPage(cms: CmsReader, now: Date): Promise<AlertsPage> {
  const [body, inbox, cleared] = await Promise.all([
    cms.read(
      `/api/alerts?${query({ depth: '0', limit: String(MEMBER_ALERT_QUOTA), sort: 'rule,id' })}`,
    ),
    readAlertInbox(cms, now, CLEARED_AT_ONCE),
    readCleared(cms, now),
  ])
  const placed = docsOf(body).flatMap((doc) => {
    const [alert] = readAlerts({ docs: [doc] })
    return alert === undefined
      ? []
      : [{ alert, holding: asRelationId(doc['holding']), research: asRelationId(doc['research']) }]
  })
  const idsOf = (field: AlertSubjectField) => [
    ...new Set(placed.flatMap((row) => row[field] ?? [])),
  ]
  const subjects = (
    await Promise.all([
      subjectsOf(cms, 'holding', idsOf('holding')),
      subjectsOf(cms, 'research', idsOf('research')),
    ])
  ).flat()
  const symbolOf = (field: AlertSubjectField, doc: Record<string, unknown>) =>
    asText(doc[SUBJECTS[field].symbol])
  const symbols = subjects.flatMap(({ field, doc }) => symbolOf(field, doc) ?? [])
  const prices = await latestPrices(cms, [...new Set(symbols)])
  const watched = subjects.map(({ field, id, doc }): WatchedSubject => {
    const symbol = symbolOf(field, doc)
    const quote = symbol === null ? undefined : prices.get(symbol)
    const zone = readBuyZone(doc['buyZone'])
    const watch = {
      hasSymbol: symbol !== null,
      quoteCurrency: quote?.currency ?? null,
      quotePrice: quote?.price ?? null,
      hasZone: zone !== null,
      zoneCurrency: zone?.currency ?? null,
    }
    return {
      key: `${field}-${id}`,
      name: asText(doc[SUBJECTS[field].name]) ?? '',
      to: SUBJECTS[field].to(id),
      blocked: SUBJECTS[field].blocked(doc),
      rows: placed.filter((row) => row[field] === id).map(({ alert }) => lineOf(alert, watch, now)),
    }
  })
  return {
    inbox,
    cleared,
    watched: watched.sort((left, right) => left.name.localeCompare(right.name, locale())),
  }
}

/** The alerts on a holding, read against its latest price. */
export async function readHoldingAlerts(
  cms: CmsReader,
  id: string,
  doc: Record<string, unknown>,
): Promise<{
  readonly board: AlertBoard
  readonly currency: string | null
  readonly price: number | null
}> {
  const blocked = holdingWatchBlockedBecause(doc)
  const symbol = blocked === null ? asText(doc['symbol']) : null
  const prices = await latestPrices(cms, symbol === null ? [] : [symbol])
  const quote = symbol === null ? undefined : prices.get(symbol)
  const quoteCurrency = quote?.currency ?? null
  const price = quote?.price ?? null
  const board = await readAlertBoard(
    cms,
    { field: 'holding', id },
    new Date(),
    {
      hasSymbol: symbol !== null,
      quoteCurrency,
      quotePrice: price,
      hasZone: false,
      zoneCurrency: null,
    },
    blocked,
  )
  const currency = quoteCurrency ?? asText(asRecord(doc['costBasis'])?.['currency'])
  return { board, currency, price }
}

async function createAlert(
  cms: CmsReader,
  subject: AlertSubject,
  fields: Record<string, unknown>,
): Promise<FormFailure | null> {
  const saved = await writeDoc(
    cms,
    '/api/alerts',
    'POST',
    { ...fields, [subject.field]: Number(subject.id) },
    { fallback: ALERT_FALLBACK },
  )
  return saved.ok ? null : saved.failure
}

function thresholdRuleOf(form: FormData): AlertRule | null {
  const raw = textOf(form, 'rule')
  return THRESHOLD_ALERT_RULES.includes(raw as (typeof THRESHOLD_ALERT_RULES)[number])
    ? (raw as AlertRule)
    : null
}

async function watchRefusal(cms: CmsReader, subject: AlertSubject): Promise<string | null> {
  if (subject.field === 'holding') {
    return holdingWatchBlockedBecause(
      requireRow(await cms.readMaybe(`/api/holdings/${subject.id}?depth=0`)),
    )
  }
  const doc = requireRow(await cms.readMaybe(`/api/research/${subject.id}?depth=0`))
  return asText(doc['quoteSymbol']) === null ? NO_SYMBOL_TO_WATCH : null
}

async function refusedAsDuplicate(
  cms: CmsReader,
  subject: AlertSubject,
  rule: AlertRule,
  threshold: number | null,
  currency: string,
): Promise<FormFailure | null> {
  const existing = await alertsOn(cms, subject)
  return duplicateOf(existing, { rule, threshold, currency })
    ? { message: duplicateAlert(subjectNoun(subject.field)), fields: {} }
    : null
}

async function addThresholdAlert(
  cms: CmsReader,
  subject: AlertSubject,
  form: FormData,
): Promise<FormFailure | null> {
  const rule = thresholdRuleOf(form)
  if (rule === null) {
    return { message: null, fields: { rule: t('Pick one of the price rules.') } }
  }
  const refusal = await watchRefusal(cms, subject)
  if (refusal !== null) {
    return { message: refusal, fields: {} }
  }
  const priced = isPriceAlertRule(rule)
  const currency = priced ? currencyOf(form, 'currency') : null
  if (priced && currency === null) {
    return { message: null, fields: { currency: currencyRequiredMessage(rule) } }
  }
  const numbers = readForm(() => ({
    threshold: numberOf(form, 'threshold'),
    cooldownHours: numberOf(form, 'cooldownHours'),
  }))
  if (!numbers.ok) {
    return numbers.failure
  }
  const { threshold, cooldownHours } = numbers.value
  const duplicate = await refusedAsDuplicate(cms, subject, rule, threshold, currency ?? '')
  if (duplicate !== null) {
    return duplicate
  }
  const fields: Record<string, unknown> = { rule, threshold }
  if (priced) {
    fields['currency'] = currency
  }
  if (cooldownHours !== null) {
    fields['cooldownHours'] = wholeCooldownHours(cooldownHours)
  }
  return await createAlert(cms, subject, fields)
}

export async function applyAlertIntent(
  cms: CmsReader,
  subject: AlertSubject,
  intent: string,
  form: FormData,
): Promise<FormFailure | null> {
  if (intent === 'alert-zone') {
    if (subject.field !== 'research') {
      return { message: ZONE_NEEDS_NOTE, fields: {} }
    }
    const duplicate = await refusedAsDuplicate(cms, subject, 'enters-buy-zone', null, '')
    return duplicate ?? (await createAlert(cms, subject, { rule: 'enters-buy-zone' }))
  }
  if (intent === 'alert-threshold') {
    return await addThresholdAlert(cms, subject, form)
  }
  return await changeAlert(cms, intent, form)
}

/** Pauses, resumes or deletes one alert, whatever it watches. */
export async function changeAlert(
  cms: CmsReader,
  intent: string,
  form: FormData,
): Promise<FormFailure | null> {
  const id = requireRowId(textOf(form, 'alertId'))
  const saved =
    intent === 'alert-delete'
      ? await writeDoc(cms, `/api/alerts/${id}`, 'DELETE', undefined, { fallback: ALERT_FALLBACK })
      : await writeDoc(
          cms,
          `/api/alerts/${id}`,
          'PATCH',
          { active: textOf(form, 'active') === 'true' },
          { fallback: ALERT_FALLBACK },
        )
  return saved.ok ? null : saved.failure
}

export async function acknowledgeEvent(cms: CmsReader, form: FormData): Promise<string | null> {
  const id = requireRowId(textOf(form, 'eventId'))
  const saved = await writeDoc(
    cms,
    `/api/alert-events/${id}`,
    'PATCH',
    { acknowledgedAt: new Date().toISOString() },
    { fallback: ACK_FALLBACK },
  )
  return saved.ok ? null : failureText(saved.failure, ACK_FALLBACK)
}

/** Clears the alerts that were on the page, and none that fired since. */
export async function acknowledgeEvents(cms: CmsReader, form: FormData): Promise<string | null> {
  const ids = form
    .getAll('eventId')
    .slice(0, CLEARED_AT_ONCE)
    .map((id) => requireRowId(typeof id === 'string' ? id : ''))
  const saved = await writeDoc(
    cms,
    `/api/alert-events?${query({ 'where[id][in]': ids.join(','), depth: '0' })}`,
    'PATCH',
    { acknowledgedAt: new Date().toISOString() },
    { fallback: ACK_ALL_FALLBACK },
  )
  return saved.ok ? null : failureText(saved.failure, ACK_ALL_FALLBACK)
}

export async function confirmBuyZoneDoc(
  cms: CmsReader,
  researchId: string,
  doc: Record<string, unknown>,
): Promise<string | null> {
  const zone = readBuyZone(doc['buyZone'])
  if (zone === null) {
    return t('There is no buy zone on this note to confirm.')
  }
  const effective = effectiveValuation(doc)
  if (effective === null) {
    return t('This note carries no valuation, so there is nothing to confirm the zone against.')
  }
  const saved = await writeDoc(
    cms,
    `/api/research/${researchId}`,
    'PATCH',
    {
      buyZone: {
        low: zone.low,
        high: zone.high,
        currency: zone.currency,
        rationaleNote: zone.rationaleNote,
        derivedFromValue: { value: effective.value, basis: effective.basis },
      },
    },
    { fallback: ZONE_FALLBACK },
  )
  return saved.ok ? null : failureText(saved.failure, ZONE_FALLBACK)
}

export async function confirmBuyZone(cms: CmsReader, researchId: string): Promise<string | null> {
  const doc = requireRow(await cms.readMaybe(`/api/research/${researchId}?depth=0`))
  return confirmBuyZoneDoc(cms, researchId, doc)
}
