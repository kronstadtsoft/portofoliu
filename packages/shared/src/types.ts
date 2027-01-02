export const COLLECTION_SLUGS = [
  'accounts',
  'holdings',
  'snapshots',
  'prices',
  'fx-rates',
  'market-history',
  'price-history',
  'price-fetch-log',
  'tags',
  'research',
  'artifacts',
  'transactions',
  'events',
  'policies',
  'checklist-templates',
  'alerts',
  'alert-events',
  'user-settings',
  'api-keys',
  'api-key-usage',
  'calendar-links',
  'two-step',
  'push-devices',
  'users',
] as const

export type CollectionSlug = (typeof COLLECTION_SLUGS)[number]

export const TENANT_COLLECTION_SLUGS = [
  'accounts',
  'holdings',
  'snapshots',
  'tags',
  'research',
  'artifacts',
  'transactions',
  'events',
  'policies',
  'checklist-templates',
  'alerts',
  'alert-events',
  'user-settings',
  'api-keys',
  'api-key-usage',
  'calendar-links',
  'two-step',
  'push-devices',
] as const satisfies readonly CollectionSlug[]

export type TenantCollectionSlug = (typeof TENANT_COLLECTION_SLUGS)[number]

/** The euro and every currency that the European Central Bank sets a daily rate for. */
export const CURRENCY_CODES = [
  'EUR',
  'USD',
  'GBP',
  'RON',
  'CHF',
  'JPY',
  'CAD',
  'AUD',
  'SEK',
  'NOK',
  'DKK',
  'PLN',
  'HUF',
  'CZK',
  'BRL',
  'CNY',
  'HKD',
  'IDR',
  'ILS',
  'INR',
  'ISK',
  'KRW',
  'MXN',
  'MYR',
  'NZD',
  'PHP',
  'SGD',
  'THB',
  'TRY',
  'ZAR',
] as const

export type CurrencyCode = (typeof CURRENCY_CODES)[number]

export const HOLDING_KINDS = [
  'stock',
  'etf',
  'fund',
  'bond',
  'crypto',
  'cash',
  'real-estate',
  'gold',
  'other',
  'liability',
] as const

export type HoldingKind = (typeof HOLDING_KINDS)[number]

export const HOLDING_KIND_LABELS: Record<HoldingKind, string> = {
  stock: 'Stock',
  etf: 'ETF',
  fund: 'Fund',
  bond: 'Bond',
  crypto: 'Crypto',
  cash: 'Cash',
  'real-estate': 'Real estate',
  gold: 'Gold',
  other: 'Other',
  liability: 'Liability',
}

export const LIABILITY_KIND = 'liability' satisfies HoldingKind

export const isLiabilityKind = (kind: HoldingKind): boolean => kind === LIABILITY_KIND

export const LIABILITY_SIGN_RULE =
  'A liability records the positive balance owed and net worth subtracts it: a 60000 EUR ' +
  'mortgage is kind liability with a manual value of 60000, never an asset of -60000.'

export const VALUATION_SOURCES = ['price-feed', 'manual'] as const

export type ValuationSource = (typeof VALUATION_SOURCES)[number]

export const VALUATION_SOURCE_LABELS: Record<ValuationSource, string> = {
  'price-feed': 'Price feed',
  manual: 'Manual',
}

export const HOLDING_LIFECYCLES = ['active', 'suspended', 'delisted'] as const

export type HoldingLifecycle = (typeof HOLDING_LIFECYCLES)[number]

export const HOLDING_LIFECYCLE_LABELS: Record<HoldingLifecycle, string> = {
  active: 'Trading normally',
  suspended: 'Trading suspended',
  delisted: 'Delisted',
}

export const toHoldingLifecycle = (value: unknown): HoldingLifecycle =>
  HOLDING_LIFECYCLES.includes(value as HoldingLifecycle) ? (value as HoldingLifecycle) : 'active'

export const ACCOUNT_TYPES = ['broker', 'bank', 'cash', 'property', 'commodity', 'other'] as const

export type AccountType = (typeof ACCOUNT_TYPES)[number]

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  broker: 'Broker',
  bank: 'Bank',
  cash: 'Cash',
  property: 'Property',
  commodity: 'Commodity',
  other: 'Other',
}

export const PRICE_SOURCES = ['yahoo', 'cnbc', 'gold-api', 'scrape', 'manual'] as const

export type PriceSource = (typeof PRICE_SOURCES)[number]

export const PRICE_SOURCE_LABELS: Record<PriceSource, string> = {
  yahoo: 'Yahoo Finance',
  cnbc: 'CNBC',
  'gold-api': 'Gold API',
  scrape: 'Scrape',
  manual: 'Manual',
}

export const FX_SOURCES = ['frankfurter', 'er-api', 'manual'] as const

export type FxSource = (typeof FX_SOURCES)[number]

export const FX_SOURCE_LABELS: Record<FxSource, string> = {
  frankfurter: 'Frankfurter',
  'er-api': 'ExchangeRate-API',
  manual: 'Manual',
}

export const EVENT_TYPES = [
  'earnings',
  'ex-dividend',
  'agm',
  'guidance',
  'checkpoint',
  'macro',
  'custom',
] as const

export type EventType = (typeof EVENT_TYPES)[number]

export const EVENT_TYPE_LABELS: Record<EventType, string> = {
  earnings: 'Earnings',
  'ex-dividend': 'Ex-dividend',
  agm: 'AGM',
  guidance: 'Guidance',
  checkpoint: 'Checkpoint',
  macro: 'Macro',
  custom: 'Custom',
}

export const RESEARCH_STATUSES = ['watchlist', 'researching', 'owned', 'passed'] as const

export type ResearchStatus = (typeof RESEARCH_STATUSES)[number]

export const RESEARCH_STATUS_LABELS: Record<ResearchStatus, string> = {
  watchlist: 'Watchlist',
  researching: 'Researching',
  owned: 'Owned',
  passed: 'Passed',
}

export const VALUATION_METHODS = ['dcf', 'multiples', 'nav', 'owner-earnings', 'other'] as const

export type ValuationMethod = (typeof VALUATION_METHODS)[number]

export const VALUATION_METHOD_LABELS: Record<ValuationMethod, string> = {
  dcf: 'DCF',
  multiples: 'Multiples',
  nav: 'NAV',
  'owner-earnings': 'Owner earnings',
  other: 'Other',
}

export const ARTIFACT_TYPES = [
  'annual-report',
  'quarterly-report',
  'dcf',
  'news',
  'transcript',
  'presentation',
  'other',
] as const

export type ArtifactType = (typeof ARTIFACT_TYPES)[number]

export const ARTIFACT_TYPE_LABELS: Record<ArtifactType, string> = {
  'annual-report': 'Annual report',
  'quarterly-report': 'Quarterly report',
  dcf: 'DCF model',
  news: 'News',
  transcript: 'Transcript',
  presentation: 'Presentation',
  other: 'Other',
}

export const TAG_KINDS = ['idea-source', 'theme', 'other'] as const

export type TagKind = (typeof TAG_KINDS)[number]

export const TAG_KIND_LABELS: Record<TagKind, string> = {
  'idea-source': 'Idea source',
  theme: 'Theme',
  other: 'Other',
}

export const USER_ROLES = ['owner', 'agent', 'member'] as const

export type UserRole = (typeof USER_ROLES)[number]

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  owner: 'Owner',
  agent: 'Agent',
  member: 'Member',
}

export const USER_STATUSES = ['active', 'suspended'] as const

export type UserStatus = (typeof USER_STATUSES)[number]

export const USER_STATUS_LABELS: Record<UserStatus, string> = {
  active: 'Active',
  suspended: 'Suspended',
}

export const SOCIAL_PROVIDERS = ['apple', 'google'] as const

export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number]

export const SOCIAL_PROVIDER_LABELS: Record<SocialProvider, string> = {
  apple: 'Apple',
  google: 'Google',
}

export const isSocialProvider = (value: unknown): value is SocialProvider =>
  typeof value === 'string' && SOCIAL_PROVIDERS.includes(value as SocialProvider)

export const REAUTH_REQUIRED_CODE = 'reauth-required'

/** A member signing in again chose a provider account that is not linked to their membership. */
export const OTHER_MEMBER_CODE = 'other-member'

export const ACCOUNT_SUSPENDED_CODE = 'account-suspended'

export interface AccountSuspendedData {
  readonly code: typeof ACCOUNT_SUSPENDED_CODE
}

/** The password was right, but the member has not used the link that confirms their address. */
export const EMAIL_UNCONFIRMED_CODE = 'email-unconfirmed'

export const REGISTRATION_FULL_CODE = 'registration-full'

export const LINK_EXPIRED_CODE = 'link-expired'

export const LINK_INVALID_CODE = 'link-invalid'

// A reset that wrote the new password but could not finish signing the member in. The patched
// payload names this code itself, so the two must stay equal.
export const PASSWORD_SAVED_CODE = 'password-saved'

export const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const SIGNUP_LINK_HOURS = 24

export const UNVERIFIED_ACCOUNT_DAYS = 7

export const SUSPENDED_ACCOUNT_MONTHS = 12

export const MINIMUM_AGE = 18

export const LEDGER_UPSIDE_BASES = ['point', 'ev'] as const

export type LedgerUpsideBasis = (typeof LEDGER_UPSIDE_BASES)[number]

export const LEDGER_UPSIDE_BASIS_LABELS: Record<LedgerUpsideBasis, string> = {
  point: 'Point estimate',
  ev: 'Scenario expected value',
}

export const MIN_ANCHORING_STREAK = 2

export const MAX_ANCHORING_STREAK = 10

export const DEFAULT_USER_SETTINGS = {
  baseCurrency: 'EUR',
  priceStaleAfterMinutes: 120,
  fxStaleAfterHours: 36,
  manualValueStaleAfterDays: 180,
  ledgerUpsideBasis: 'point',
  anchoringStreakThreshold: 3,
  anchoringFlagEnabled: true,
  timeZone: 'Europe/Bucharest',
} as const satisfies {
  readonly baseCurrency: CurrencyCode
  readonly priceStaleAfterMinutes: number
  readonly fxStaleAfterHours: number
  readonly manualValueStaleAfterDays: number
  readonly ledgerUpsideBasis: LedgerUpsideBasis
  readonly anchoringStreakThreshold: number
  readonly anchoringFlagEnabled: boolean
  readonly timeZone: string
}

export const CMS_ORIGIN = 'https://cms.portofoliu.app'

export const WEB_ORIGIN = 'https://portofoliu.app'

export const MCP_ORIGIN = 'https://mcp.portofoliu.app'

export const MCP_ROUTE = '/mcp'

export const MCP_URL = `${MCP_ORIGIN}${MCP_ROUTE}`

export const PRICES_ORIGIN = 'https://prices.portofoliu.app'

export const BACKUP_ORIGIN = 'https://backup.portofoliu.app'

export const MCP_KEY_LABEL_PREFIX = 'MCP · '
