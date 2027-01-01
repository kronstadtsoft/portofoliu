import {
  ACCOUNT_TYPE_LABELS,
  type AccountType,
  type AlertRule,
  API_KEY_SCOPE_LABELS,
  type ApiKeyScope,
  ARTIFACT_TYPE_LABELS,
  type ArtifactType,
  EVENT_REPEAT_LABELS,
  EVENT_TYPE_LABELS,
  type EventRepeat,
  type EventType,
  HOLDING_KIND_LABELS,
  type HoldingKind,
  POLICY_STATUS_LABELS,
  type PolicyStatus,
  RESEARCH_STATUS_LABELS,
  type ResearchStatus,
  TRANSACTION_TYPE_LABELS,
  type TransactionType,
} from '@portfolio/shared'
import type { LocaleCode } from '@/lib/format'

interface Labels {
  readonly accountType: Record<AccountType, string>
  readonly alertRule: Record<AlertRule, string>
  readonly apiKeyScope: Record<ApiKeyScope, string>
  readonly artifactType: Record<ArtifactType, string>
  /** The lines of the starter checklists, by their stored text. A member's own line is not here. */
  readonly checklistItem: Readonly<Record<string, string>>
  readonly eventRepeat: Record<EventRepeat, string>
  readonly eventType: Record<EventType, string>
  readonly holdingKind: Record<HoldingKind, string>
  readonly policyStatus: Record<PolicyStatus, string>
  readonly researchStatus: Record<ResearchStatus, string>
  readonly transactionType: Record<TransactionType, string>
}

const en: Labels = {
  accountType: ACCOUNT_TYPE_LABELS,
  // In the words of the saved alerts, which the member sees next.
  alertRule: {
    'crosses-below': 'Falls below',
    'crosses-above': 'Rises above',
    'day-move-exceeds-pct': 'Moves in a day more than',
    'enters-buy-zone': 'Enters the buy zone',
  },
  apiKeyScope: API_KEY_SCOPE_LABELS,
  artifactType: ARTIFACT_TYPE_LABELS,
  checklistItem: {},
  eventRepeat: EVENT_REPEAT_LABELS,
  eventType: EVENT_TYPE_LABELS,
  holdingKind: HOLDING_KIND_LABELS,
  policyStatus: POLICY_STATUS_LABELS,
  researchStatus: RESEARCH_STATUS_LABELS,
  transactionType: TRANSACTION_TYPE_LABELS,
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
  apiKeyScope: { read: 'Doar citire', 'read-write': 'Citire și scriere' },
  artifactType: {
    'annual-report': 'Raport anual',
    'quarterly-report': 'Raport trimestrial',
    dcf: 'Model DCF',
    news: 'Știri',
    transcript: 'Transcriere',
    presentation: 'Prezentare',
    other: 'Altele',
  },
  checklistItem: {
    'Durable moat': 'Avantaj competitiv durabil',
    'High ROIC': 'ROIC ridicat',
    'Balance sheet strength': 'Bilanț solid',
    'Honest, able management': 'Conducere onestă și capabilă',
    'Predictable earnings': 'Profituri previzibile',
    'Pricing power': 'Putere de a stabili prețuri',
    'Reinvestment runway': 'Loc pentru reinvestire',
    'Insider alignment': 'Conducerea are aceleași interese',
    'Survivable balance sheet': 'Bilanț care rezistă la greu',
    'Earnings predictability': 'Previzibilitatea profiturilor',
    'What must go wrong to lose 50%?': 'Ce trebuie să meargă prost ca să pierzi 50%?',
    'Is a forced seller present?': 'Există un vânzător forțat?',
    'Exit or catalyst path': 'Cale de ieșire sau catalizator',
  },
  eventRepeat: {
    monthly: 'În fiecare lună',
    quarterly: 'La fiecare 3 luni',
    'half-yearly': 'La fiecare 6 luni',
    yearly: 'În fiecare an',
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
  policyStatus: { draft: 'Ciornă', current: 'Curent', archived: 'Arhivat' },
  researchStatus: {
    watchlist: 'De urmărit',
    researching: 'În analiză',
    owned: 'Deținută',
    passed: 'Respinsă',
  },
  transactionType: {
    buy: 'Cumpărare',
    sell: 'Vânzare',
    dividend: 'Dividend',
    interest: 'Dobândă',
    fee: 'Comision',
  },
}

export const LABELS: Record<LocaleCode, Labels> = { en, ro }

/** A label for a value the server sent, which a newer server may have added since this build. */
export const labelOf = (labels: Readonly<Record<string, string>>, value: string): string =>
  Object.hasOwn(labels, value) ? (labels[value] ?? value) : value
