import {
  ACCOUNT_TYPE_LABELS,
  type AccountType,
  ALERT_RULE_LABELS,
  type AlertRule,
  ARTIFACT_TYPE_LABELS,
  type ArtifactType,
  EVENT_TYPE_LABELS,
  type EventType,
  HOLDING_KIND_LABELS,
  type HoldingKind,
  RESEARCH_STATUS_LABELS,
  type ResearchStatus,
} from '@portfolio/shared'
import type { LocaleCode } from '@/lib/format'

interface Labels {
  readonly accountType: Record<AccountType, string>
  readonly alertRule: Record<AlertRule, string>
  readonly artifactType: Record<ArtifactType, string>
  readonly eventType: Record<EventType, string>
  readonly holdingKind: Record<HoldingKind, string>
  readonly researchStatus: Record<ResearchStatus, string>
}

const en: Labels = {
  accountType: ACCOUNT_TYPE_LABELS,
  alertRule: ALERT_RULE_LABELS,
  artifactType: ARTIFACT_TYPE_LABELS,
  eventType: EVENT_TYPE_LABELS,
  holdingKind: HOLDING_KIND_LABELS,
  researchStatus: RESEARCH_STATUS_LABELS,
}

const ro: Labels = {
  accountType: {
    broker: 'Broker',
    bank: 'Bancă',
    cash: 'Numerar',
    property: 'Imobiliar',
    commodity: 'Mărfuri',
    other: 'Altele',
  },
  alertRule: {
    'crosses-below': 'Scade sub',
    'crosses-above': 'Urcă peste',
    'day-move-exceeds-pct': 'Variație zilnică peste',
    'enters-buy-zone': 'Intră în zona de cumpărare',
  },
  artifactType: {
    'annual-report': 'Raport anual',
    'quarterly-report': 'Raport trimestrial',
    dcf: 'Model DCF',
    news: 'Știri',
    transcript: 'Transcriere',
    presentation: 'Prezentare',
    other: 'Altele',
  },
  eventType: {
    earnings: 'Rezultate',
    'ex-dividend': 'Ex-dividend',
    agm: 'AGA',
    guidance: 'Prognoză',
    checkpoint: 'Verificare',
    macro: 'Macro',
    custom: 'Personalizat',
  },
  holdingKind: {
    stock: 'Acțiune',
    etf: 'ETF',
    fund: 'Fond',
    bond: 'Obligațiune',
    crypto: 'Cripto',
    cash: 'Numerar',
    'real-estate': 'Imobiliare',
    gold: 'Aur',
    other: 'Altele',
    liability: 'Datorie',
  },
  researchStatus: {
    watchlist: 'De urmărit',
    researching: 'În analiză',
    owned: 'Deținută',
    passed: 'Respinsă',
  },
}

export const LABELS: Record<LocaleCode, Labels> = { en, ro }

/** A label for a value the server sent, which a newer server may have added since this build. */
export const labelOf = (labels: Readonly<Record<string, string>>, value: string): string =>
  labels[value] ?? value
