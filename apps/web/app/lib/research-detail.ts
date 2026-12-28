import {
  ARTIFACT_TYPE_LABELS,
  type ArtifactType,
  type LedgerUpsideBasis,
  type NetWorthPrice,
  VALUATION_METHOD_LABELS,
  type ValuationMethod,
} from '@portfolio/shared'
import type { ArtifactRow, IndicatorItem, ResearchUpdate } from '../components/research-ui'
import { phrase, said, t } from '../i18n/text'
import { buyZoneGap, readBuyZone } from './buy-zone'
import { checklistScore, readChecklistItems } from './checklist-items'
import { asArray, asNumber, asRecord, asText, docsOf } from './cms-json'
import { savedOf } from './ledger-fields'
import { INDICATOR_FIELDS } from './research-fields'
import { isPriceStale, marginFor, readStatus, readTags, upsideValueOf } from './research-list'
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

export function artifactName(doc: Record<string, unknown>, id: number | string): string {
  return asText(doc['originalFilename']) ?? `artifact-${id}`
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
          typeLabel: said(ARTIFACT_TYPE_LABELS[type as ArtifactType] ?? type),
          year: asNumber(doc['year']),
          filename: artifactName(doc, id),
          filesize: asNumber(doc['filesize']),
          notes: asText(doc['notes']),
        },
      ]
    })
    .sort((left, right) => (right.year ?? 0) - (left.year ?? 0) || right.id - left.id)
}

export const ZONE_CONFIRMED = phrase('The zone now carries the current valuation.')

export const ZONE_CONFIRMED_ALERT_LIVE = phrase(
  'The zone now carries the current valuation. The buy zone alert is live again.',
)

export function savedNoticeFor(
  params: URLSearchParams,
  company: string,
  zoneAlertLive: boolean,
  unverifiedSymbol: string | null = null,
): string | null {
  const saved = savedOf(params)
  if (saved === null) {
    return null
  }
  const warning =
    unverifiedSymbol === null
      ? ''
      : ` ${t('{symbol} could not be checked because price sources were unreachable — double-check the symbol if no price arrives.', { symbol: unverifiedSymbol })}`
  if (saved.kind === 'added') {
    return t('Filed {company}.{warning}', { company, warning })
  }
  if (saved.kind === 'updated') {
    return t('Saved {company}.{warning}', { company, warning })
  }
  if (saved.kind === 'confirmed') {
    return said(zoneAlertLive ? ZONE_CONFIRMED_ALERT_LIVE : ZONE_CONFIRMED)
  }
  if (saved.kind === 'removed') {
    return t('Deleted a document from {company}.', { company })
  }
  if (saved.kind === 'attached') {
    return t('Attached the document to {company}.', { company })
  }
  return saved.kind === 'logged' ? t('Logged an update to {company}.', { company }) : null
}

export function uncomparedBecause(
  quoteCurrency: string | null,
  quoteSymbol: string | null,
): string {
  if (quoteCurrency !== null) {
    return t(' — the latest price is in {quoteCurrency}, so the two are not compared.', {
      quoteCurrency,
    })
  }
  if (quoteSymbol === null) {
    return t(' — this note carries no symbol, so nothing is compared.')
  }
  return t(' — no price for {quoteSymbol} has arrived yet, so nothing is compared.', {
    quoteSymbol,
  })
}

export interface ResearchStaleness {
  readonly staleAfterMinutes: number
  readonly now: Date
}

export function shapeResearchDetail(
  id: string,
  doc: Record<string, unknown>,
  price: NetWorthPrice | undefined,
  upsideBasis: LedgerUpsideBasis,
  staleness?: ResearchStaleness,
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
    company: asText(doc['company']) ?? t('Untitled'),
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
        : {
            price: price.price,
            currency: price.currency,
            fetchedAt: price.fetchedAt,
            checkedAt: price.checkedAt,
            stale:
              staleness === undefined
                ? false
                : isPriceStale(price.checkedAt, staleness.now, staleness.staleAfterMinutes),
          },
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
