import {
  ARTIFACT_TYPE_LABELS,
  type ArtifactType,
  type LedgerUpsideBasis,
  type NetWorthPrice,
  VALUATION_METHOD_LABELS,
  type ValuationMethod,
} from '@portfolio/shared'
import type { ArtifactRow, IndicatorItem, ResearchUpdate } from '../components/research-ui'
import { buyZoneGap, readBuyZone } from './buy-zone'
import { checklistScore, readChecklistItems } from './checklist-items'
import { asArray, asNumber, asRecord, asText, docsOf } from './cms-json'
import { savedOf } from './ledger-fields'
import { INDICATOR_FIELDS } from './research-fields'
import { marginFor, readStatus, readTags, upsideValueOf } from './research-list'
import { readScenarios, scenarioSummary } from './research-scenarios'

function readIndicators(value: unknown): readonly IndicatorItem[] {
  const indicators = asRecord(value)
  return INDICATOR_FIELDS.map((field) => ({
    label: field.label,
    value: asNumber(indicators?.[field.key]),
    suffix: field.suffix,
  }))
}

function readUpdates(value: unknown): readonly ResearchUpdate[] {
  return asArray(value)
    .flatMap((entry) => {
      const update = asRecord(entry)
      const note = asText(update?.['note'])
      if (update === null || note === null) {
        return []
      }
      return [
        {
          id: asText(update['id']) ?? note,
          date: asText(update['date']),
          note,
          priceAtUpdate: asNumber(update['priceAtUpdate']),
        },
      ]
    })
    .sort((left, right) => (right.date ?? '').localeCompare(left.date ?? ''))
}

// A row uploaded before the stored object got a random name keeps the member's name in
// `filename` alone.
export function artifactName(doc: Record<string, unknown>, id: number | string): string {
  return asText(doc['originalFilename']) ?? asText(doc['filename']) ?? `artifact-${id}`
}

function readArtifacts(value: unknown): readonly ArtifactRow[] {
  return docsOf(value)
    .flatMap((doc) => {
      const id = asNumber(doc['id'])
      if (id === null) {
        return []
      }
      const type = asText(doc['type']) ?? 'other'
      return [
        {
          id,
          type,
          typeLabel: ARTIFACT_TYPE_LABELS[type as ArtifactType] ?? type,
          year: asNumber(doc['year']),
          filename: artifactName(doc, id),
          filesize: asNumber(doc['filesize']),
          notes: asText(doc['notes']),
        },
      ]
    })
    .sort((left, right) => (right.year ?? 0) - (left.year ?? 0) || right.id - left.id)
}

export const ZONE_CONFIRMED = 'The zone now carries the current valuation.'

export const ZONE_CONFIRMED_ALERT_LIVE = `${ZONE_CONFIRMED} The buy zone alert is live again.`

export function savedNoticeFor(
  params: URLSearchParams,
  company: string,
  zoneAlertLive: boolean,
): string | null {
  const saved = savedOf(params)
  if (saved === null) {
    return null
  }
  if (saved.kind === 'added') {
    return `Filed ${company}.`
  }
  if (saved.kind === 'updated') {
    return `Saved ${company}.`
  }
  if (saved.kind === 'confirmed') {
    return zoneAlertLive ? ZONE_CONFIRMED_ALERT_LIVE : ZONE_CONFIRMED
  }
  return saved.kind === 'logged' ? `Logged an update to ${company}.` : null
}

export function uncomparedBecause(
  quoteCurrency: string | null,
  quoteSymbol: string | null,
): string {
  if (quoteCurrency !== null) {
    return ` — the latest price is in ${quoteCurrency}, so the two are not compared.`
  }
  if (quoteSymbol === null) {
    return ' — this note carries no symbol, so nothing is compared.'
  }
  return ` — no price for ${quoteSymbol} has arrived yet, so nothing is compared.`
}

export function shapeResearchDetail(
  id: string,
  doc: Record<string, unknown>,
  price: NetWorthPrice | undefined,
  upsideBasis: LedgerUpsideBasis,
) {
  const intrinsic = asRecord(doc['intrinsicValue'])
  const valuePerShare = asNumber(intrinsic?.['valuePerShare'])
  const valueCurrency = asText(intrinsic?.['currency'])
  const method = asText(intrinsic?.['method'])
  const comparable =
    price !== undefined && valueCurrency !== null && price.currency === valueCurrency
  const expected = asRecord(doc['expectedReturn'])
  const checklist = readChecklistItems(doc['checklistItems'])
  const scenarios = scenarioSummary(
    readScenarios(doc['scenarios']),
    comparable && price !== undefined ? price.price : null,
  )
  const buyZone = readBuyZone(doc['buyZone'])
  const upside = upsideValueOf(doc, upsideBasis)

  return {
    id,
    company: asText(doc['company']) ?? 'Untitled',
    ticker: asText(doc['ticker']),
    quoteSymbol: asText(doc['quoteSymbol']),
    status: readStatus(doc['status']),
    tags: readTags(doc['tags']),
    description: asText(doc['description']),
    thesis: doc['thesis'] ?? null,
    bullCase: doc['bullCase'] ?? null,
    bearCase: doc['bearCase'] ?? null,
    valuation: {
      valuePerShare,
      currency: valueCurrency,
      methodLabel:
        method === null ? null : (VALUATION_METHOD_LABELS[method as ValuationMethod] ?? method),
      notes: asText(intrinsic?.['notes']),
      asOf: asText(intrinsic?.['asOf']),
    },
    quote:
      price === undefined
        ? null
        : { price: price.price, currency: price.currency, fetchedAt: price.fetchedAt },
    comparable,
    scenarios,
    buyZone,
    zoneGap: buyZoneGap(price, buyZone),
    upside,
    margin: marginFor(price, upside.value, valueCurrency),
    expectedReturn: {
      annualizedPct: asNumber(expected?.['annualizedPct']),
      horizonYears: asNumber(expected?.['horizonYears']),
      notes: asText(expected?.['notes']),
    },
    checklist,
    checklistScore: checklistScore(checklist),
    checklistTemplate: asText(asRecord(doc['checklistTemplate'])?.['name']),
    indicators: readIndicators(doc['indicators']),
    updates: readUpdates(doc['updates']),
    artifacts: readArtifacts(doc['artifacts']),
  }
}
