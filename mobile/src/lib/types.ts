import type {
  AlertRule,
  AllocationTargets,
  ApiKeyScope,
  ApiPlan,
  CurrencyCode,
  EventRepeat,
  EventType,
  ExpectedDividend,
  ExpectedIncome,
  ExposureField,
  ExposurePart,
  ExposureSplit,
  FiredAlertLine,
  GroupTotals,
  HoldingKind,
  HoldingLifecycle,
  IndexReturn,
  LedgerTransaction,
  LedgerUpsideBasis,
  Mover,
  NoMovement,
  PerformanceRead,
  PeriodChange,
  PolicyStatus,
  PushPlatform,
  ReceivedIncome,
  ResearchStatus,
  ReturnFigures,
  ShownCompanies,
  SocialProvider,
  StockSplit,
  SummaryPeriod,
  TargetRow,
  UnrecordedDividend,
  UserRole,
  UserStatus,
  ValuationIssue,
  ValuationSource,
} from '@portfolio/shared'

export interface MobileUser {
  readonly id: number
  readonly email: string
  readonly name: string | null
  readonly role: UserRole
  readonly status: UserStatus
  readonly verified: boolean
  readonly plan: ApiPlan
  readonly hasPassword?: boolean
  readonly providers?: readonly SocialProvider[]
}

export interface SocialProvidersStatus {
  readonly google: boolean
  readonly appleWeb: boolean
  readonly appleNative: boolean
}

export interface AuthSession {
  readonly origin: string
  readonly token: string
  readonly exp: number
  readonly user: MobileUser
}

export type HistoryRange = '30d' | 'ytd' | '1y' | 'all'

export interface SinceStamp {
  /** Absent from an answer cached before the server sent it. */
  readonly at?: string
  readonly stamp: string
  readonly day: string
}

export interface AccountItem {
  readonly id: number
  readonly name: string
  readonly institution: string | null
  readonly type: string | null
  readonly currency: CurrencyCode | null
  readonly archived: boolean
  /** Absent from an answer cached before the server sent it. */
  readonly updatedAt?: string | null
}

export interface DashboardHolding {
  readonly holdingId: number
  readonly name: string
  readonly kind: HoldingKind
  readonly valuation: ValuationSource
  readonly lifecycle: HoldingLifecycle
  readonly accountId: number | null
  readonly accountName: string
  readonly symbol: string | null
  readonly quantity: number
  readonly unitMultiplier: number
  readonly unitPrice: number | null
  readonly nativeCurrency: CurrencyCode | null
  readonly nativeValue: number | null
  readonly value: number | null
  readonly issues: readonly ValuationIssue[]
  readonly stale: boolean
  readonly staleSince: SinceStamp | null
}

/** A stock split that waits for the member to say what the recorded quantity counts. */
export interface PendingSplit {
  readonly holdingId: number
  readonly name: string
  readonly symbol: string
  readonly splitAt: string
  /** Shares after the split for each share before it. */
  readonly ratio: number
  readonly quantity: number
  readonly adjusted: number
}

export interface DashboardData {
  readonly user: MobileUser
  readonly range: HistoryRange
  readonly timeZone: string
  readonly baseCurrency: CurrencyCode
  readonly asOf: string
  readonly staleSince: SinceStamp | null
  readonly netWorth: number
  readonly grossAssets: number
  readonly totalLiabilities: number
  readonly valuedCount: number
  readonly unvaluedCount: number
  readonly staleCount: number
  readonly dayChangePct: number | null
  readonly dayChangeNote: string
  /** Both absent from an answer cached before the server sent them. */
  readonly dayChangeSince?: string | null
  readonly dayChangeGap?: NoMovement | null
  readonly byKind: readonly {
    readonly kind: HoldingKind
    readonly value: number
    readonly share: number | null
  }[]
  /** Absent from an answer cached before the server sent it. */
  readonly targets?: readonly TargetRow[] | null
  readonly history: {
    readonly points: readonly { readonly date: string; readonly value: number }[]
    readonly days: number
    readonly missing: number
    readonly incomplete: number
    readonly excluded: number
    readonly trimmed: number
    readonly changePct: number | null
  } | null
  readonly inbox: FiredAlerts
  readonly holdings: readonly DashboardHolding[]
  /** Absent from an answer cached before the server sent it. */
  readonly dividendCount?: number
  /** Absent likewise. */
  readonly splits?: readonly PendingSplit[]
  readonly accounts: readonly AccountItem[]
}

export interface RawHoldingDoc {
  readonly id: number
  readonly name: string
  readonly accountId: number | null
  readonly kind: HoldingKind
  readonly valuation: ValuationSource
  readonly lifecycle: HoldingLifecycle
  readonly symbol: string | null
  readonly unitMultiplier: number | null
  readonly quantity: number
  readonly costBasis: { readonly amount: number; readonly currency: CurrencyCode | null } | null
  readonly manualValue: { readonly amount: number; readonly currency: CurrencyCode | null } | null
  readonly manualValueAsOf: string | null
  readonly closedAt: string | null
  readonly notes?: string | null
  readonly updatedAt: string | null
}

export interface HoldingRowView {
  readonly id: number
  readonly name: string
  readonly symbol: string | null
  readonly currency: string | null
  readonly quantity: number | null
  readonly unitMultiplier: number
  readonly value: number | null
  readonly owed: boolean
  readonly cost: { readonly amount: number; readonly currency: string } | null
  readonly gain: { readonly amount: number; readonly currency: string; readonly pct: number } | null
  readonly staleSince: SinceStamp | null
  readonly flags: readonly string[]
  readonly closedOn: string | null
  /** Absent from an answer cached before the server sent them. */
  readonly about?: string
  readonly noteId?: number | null
  readonly kind?: HoldingKind
  readonly issues?: readonly ValuationIssue[]
  readonly closedAt?: string | null
}

export interface HoldingGroupView {
  readonly key: string
  readonly title: string
  readonly meta: readonly string[]
  readonly subtotal: number
  readonly gross: number
  readonly owed: number
  readonly unvaluedCount: number
  readonly rows: readonly HoldingRowView[]
}

/** One account, or what is held in none, for which `account` is null. */
export interface AccountFigures
  extends Pick<HoldingsResponse['shaped'], 'owned' | 'gain' | 'groups' | 'closedGroups'> {
  readonly account: AccountItem | null
  readonly baseCurrency: CurrencyCode
  readonly timeZone: string
  readonly worth: GroupTotals
  readonly whole: ReturnFigures | null
  /** How many of its holdings the return does not count. */
  readonly leftOut: number
}

export interface HoldingsResponse {
  readonly shaped: {
    readonly mode: 'account' | 'category'
    readonly baseCurrency: CurrencyCode
    readonly valuedAt: string | null
    readonly total: number
    readonly owned: number
    readonly gain: {
      readonly amount: number
      readonly pct: number | null
      readonly covered: number
      readonly of: number
    } | null
    readonly groups: readonly HoldingGroupView[]
    readonly archivedGroups: readonly HoldingGroupView[]
    readonly archivedCount: number
    readonly closedGroups: readonly HoldingGroupView[]
    readonly closedCount: number
  }
  readonly holdings: readonly RawHoldingDoc[]
  /** Absent from an answer cached before the server sent it. */
  readonly dividends?: readonly UnrecordedDividend[]
  /** Absent likewise. */
  readonly splits?: readonly PendingSplit[]
  readonly accounts: readonly AccountItem[]
  readonly baseCurrency: CurrencyCode
  readonly timeZone: string
}

export interface ResearchEntry {
  readonly id: number
  readonly company: string
  readonly ticker: string | null
  readonly quoteSymbol: string | null
  readonly status: ResearchStatus
  readonly tags: readonly {
    readonly id: number
    readonly name: string
    readonly color: string | null
  }[]
  readonly score: number
  readonly scoreTotal: number
  readonly expectedReturn: number | null
  readonly lastPrice: {
    readonly price: number
    readonly currency: string
    readonly fetchedAt: string
    readonly checkedAt: string
    readonly stale: boolean
  } | null
  readonly margin: number | null
  readonly marginBasis: LedgerUpsideBasis
  readonly zone: { readonly inside: boolean; readonly pct: number } | null
}

export interface ResearchListData {
  readonly entries: readonly ResearchEntry[]
  readonly total: number
  readonly tags: readonly { readonly id: number; readonly name: string }[]
  readonly timeZone: string
}

export interface ResearchScenarioRow {
  readonly id: string
  readonly name: string
  readonly valuePerShare: number | null
  readonly probabilityPct: number | null
  readonly note: string | null
}

export interface ResearchChecklistRow {
  readonly key: string
  readonly label: string
  readonly checked: boolean
  readonly note: string | null
}

/** Why an alert cannot fire yet. */
export interface AlertObstacle {
  readonly code: 'no-zone' | 'zone-currency' | 'currency' | 'already-below' | 'already-above'
  /** The currency the alert or the zone is written in, and the one of the latest price. */
  readonly written: string
  readonly quote: string
}

export interface AlertRow {
  readonly id: number
  readonly rule: AlertRule
  readonly threshold: number | null
  readonly currency: string
  readonly cooldownHours: number
  readonly lastFiredAt: string | null
  readonly paused: boolean
  readonly obstacle: AlertObstacle | null
}

export interface AlertBoard {
  readonly rows: readonly AlertRow[]
  readonly hasZone: boolean
  /** Why no alert can watch this record, when none can. */
  readonly unwatched: 'no-symbol' | 'no-feed' | 'closed' | null
  /** Says it for a delisted holding, which `unwatched` calls one without a feed for older apps. */
  readonly delisted?: boolean
  /** The currency of the latest price, which a new price alert is written in. */
  readonly currency: string
  readonly price: number | null
}

/** A holding or a note with the alerts on it. */
export interface WatchedSubject {
  readonly key: string
  readonly name: string
  /** The website address of its alerts, which `alertScreen` reads. */
  readonly to: string
  readonly unwatched: AlertBoard['unwatched'] | 'delisted'
  /** True when its buy zone alert waits for the zone to be written again. */
  readonly zoneStale: boolean
  readonly rows: readonly AlertRow[]
}

export interface FiredAlerts {
  readonly rows: readonly FiredAlertLine[]
  readonly more: number
  readonly unavailable: boolean
}

export interface AlertsPageData {
  readonly inbox: FiredAlerts
  /** The ones acknowledged last. */
  readonly cleared: FiredAlerts
  readonly watched: readonly WatchedSubject[]
  /** How far from its target a category may be. Null when nothing watches the targets. */
  readonly driftPoints: number | null
  readonly timeZone: string
}

export interface HoldingAlertsData {
  readonly name: string
  readonly alerts: AlertBoard
  readonly timeZone: string
}

export interface ExposureSideView {
  /** Largest first, named by the server in the language of the app. */
  readonly parts: readonly (ExposurePart & { readonly label: string })[]
  readonly unknown: number
}

export interface ExposureData extends Omit<ExposureSplit, ExposureField> {
  readonly currency: CurrencyCode
  readonly sectors: ExposureSideView
  readonly countries: ExposureSideView
  /** The companies the money is in; absent from a server older than the app. */
  readonly look?: ShownCompanies
}

export interface Choice {
  readonly value: string
  readonly label: string
  /** Other names that a search finds it by. */
  readonly also: readonly string[]
}

export interface HoldingExposureData {
  readonly id: number
  readonly name: string
  readonly isStock: boolean
  /** How many companies are kept from the file of the fund. Absent from an older server. */
  readonly kept?: number
  readonly updatedAt: string | null
  readonly written: readonly {
    readonly field: ExposureField
    /** A list to edit, or the key of the one choice when there are options. */
    readonly text: string
    /** Written for the same symbol in another holding. */
    readonly borrowed: boolean
    readonly options: readonly Choice[] | null
  }[]
}

/** What a file of a fund says, for the member to compare and save. */
export interface FundFileData {
  readonly fund: {
    readonly count: number
    readonly share: number
    readonly unknown: readonly string[]
    readonly sheet: string | null
    readonly missing: readonly ExposureField[]
    readonly kept: number
  }
  /** Null for a list the file does not have. */
  readonly sectors: string | null
  readonly countries: string | null
  readonly contents: string
}

export interface HoldingTransactionsData {
  readonly name: string
  /** The currency a new entry starts in: the one the holding was paid in. */
  readonly currency: CurrencyCode
  readonly byHand: boolean
  readonly value: { readonly amount: number; readonly currency: CurrencyCode | null } | null
  readonly updatedAt: string | null
  /** Absent from a server older than the app. */
  readonly dividends?: readonly UnrecordedDividend[]
  /** The day it is for the member, whatever zone the phone is in. */
  readonly today: string
  readonly read: PerformanceRead
  /** The same money in each index; absent from a server older than the app. */
  readonly indexes?: readonly IndexReturn[]
  /** The splits since the first entry; absent from a server older than the app. */
  readonly splits?: readonly StockSplit[]
  /** The latest entries; `count` says how many there are in all. */
  readonly entries: readonly LedgerTransaction[]
  readonly count: number
}

/** The transactions and income of every holding. */
export interface ActivityData {
  readonly baseCurrency: CurrencyCode
  readonly dividends: readonly UnrecordedDividend[]
  /** The latest entries, or all of them when asked; `count` says how many there are. */
  readonly entries: readonly LedgerTransaction[]
  readonly count: number
  /** The name of each holding by its id. */
  readonly names: readonly (readonly [number, string])[]
  /** The symbol of each holding that has one. An older server leaves it out. */
  readonly symbols?: readonly (readonly [number, string])[]
  readonly income: ReceivedIncome | null
  /** Null when it could not be worked out. Its `dividends` stay on the server. */
  readonly expected: ExpectedIncome | null
}

export interface ValueRevision {
  readonly date: string
  readonly value: number
  readonly basis: LedgerUpsideBasis
  readonly reason: string | null
}

export interface MethodologyDoc {
  readonly id: number
  readonly title: string
  readonly status: PolicyStatus
  readonly body: unknown
  readonly updatedAt: string | null
}

export interface MethodologyData {
  /** The one changed last comes first. */
  readonly documents: readonly MethodologyDoc[]
  readonly timeZone: string
}

export interface MethodologyHistory {
  readonly document: MethodologyDoc
  /** Newest first. The first one is the document as it is now. */
  readonly versions: readonly (Omit<MethodologyDoc, 'updatedAt'> & {
    readonly savedAt: string | null
  })[]
  readonly timeZone: string
}

export interface ResearchDetailData {
  /** What the value per share was, oldest first. An answer kept from before has none. */
  readonly timeline?: {
    readonly revisions: readonly ValueRevision[]
    readonly currency: string
    /** Earlier values were in another currency and are left out. */
    readonly otherCurrency: boolean
    readonly streak: number
    readonly flagged: boolean
    readonly truncated: boolean
  }
  readonly id: string
  readonly company: string
  readonly ticker: string | null
  readonly quoteSymbol: string | null
  readonly status: ResearchStatus
  readonly tags: readonly {
    readonly id: number
    readonly name: string
    readonly color: string | null
  }[]
  readonly description: string | null
  readonly thesis: unknown
  readonly bullCase: unknown
  readonly bearCase: unknown
  readonly updatedAt: string | null
  readonly rawMethod: string | null
  readonly valuation: {
    readonly valuePerShare: number | null
    readonly currency: string | null
    readonly methodLabel: string | null
    readonly notes: string | null
    readonly asOf: string | null
  }
  readonly quote: {
    readonly price: number
    readonly currency: string
    readonly fetchedAt: string
    readonly checkedAt: string
    readonly stale: boolean
  } | null
  readonly comparable: boolean
  readonly scenarios: {
    readonly rows: readonly ResearchScenarioRow[]
    readonly expectedValue: number | null
    readonly probabilitySum: number
    readonly probabilityWarning: boolean
    readonly downsideAtBearPct: number | null
    readonly upsideDownsideRatio: number | null
    readonly allUpside: boolean
    readonly allDownside: boolean
  }
  readonly buyZone: {
    readonly low: number | null
    readonly high: number | null
    readonly currency: string | null
    readonly rationaleNote: string | null
    readonly stale: boolean
  } | null
  readonly zoneGap: { readonly inside: boolean; readonly pct: number } | null
  readonly upside: { readonly value: number | null; readonly basis: LedgerUpsideBasis }
  readonly margin: number | null
  readonly expectedReturn: {
    readonly annualizedPct: number | null
    readonly horizonYears: number | null
    readonly notes: string | null
  }
  readonly checklist: readonly ResearchChecklistRow[]
  readonly checklistScore: { readonly met: number; readonly total: number }
  readonly checklistTemplate: string | null
  readonly indicators: readonly {
    readonly label: string
    readonly value: number | null
    readonly suffix: string
  }[]
  readonly updates: readonly {
    readonly id: string
    readonly date: string | null
    readonly note: string
    readonly priceAtUpdate: number | null
  }[]
  readonly artifacts: readonly {
    readonly id: number
    readonly type: string
    readonly year: number | null
    readonly filename: string
    readonly filesize: number | null
    readonly notes: string | null
  }[]
  readonly alerts: AlertBoard
  readonly today: string
  readonly timeZone: string
}

export interface EventDetailView {
  readonly id: number
  readonly title: string
  readonly date: string
  readonly type: EventType | string
  readonly done: boolean
  readonly notes: string | null
  /** Absent from an answer cached before the server sent it. */
  readonly repeats?: EventRepeat | null
  readonly holdingId: number | null
  readonly researchId: number | null
  readonly updatedAt?: string | null
}

/** A few of the things that happened in a period, and how many more there are. */
interface SomeOf<Row> {
  readonly rows: readonly Row[]
  readonly more: number
}

/** A mover, and whether its holding is still in the ledger. */
export type SummaryMover = Mover & { readonly exists: boolean }

/** What changed over a period, and why. Each part is null when it could not be read. */
export interface SummaryData {
  readonly period: SummaryPeriod
  readonly empty: boolean
  readonly currency: string
  readonly timeZone: string
  readonly first: string
  readonly last: string
  readonly change:
    | (Omit<PeriodChange, 'up' | 'down'> & {
        readonly up: readonly SummaryMover[]
        readonly down: readonly SummaryMover[]
        readonly since: string
        readonly until: string
      })
    /** No day is stored to compare with. */
    | 'no-start'
    | null
  readonly recorded: {
    readonly bought: number
    readonly sold: number
    readonly income: number
    readonly fees: number
    readonly unconverted: number
  } | null
  readonly alerts: SomeOf<Pick<FiredAlertLine, 'id' | 'message' | 'firedAt'>> | null
  readonly notes: SomeOf<{ readonly id: number; readonly company: string }> | null
  readonly events: SomeOf<Pick<CalendarEventView, 'id' | 'title' | 'iso'>> | null
  /** Null for a period that is over, which has nothing ahead of it. */
  readonly eventsUntil: string | null
}

export interface CalendarEventView {
  readonly id: number
  readonly title: string
  readonly type: EventType | string
  readonly done: boolean
  readonly iso?: string
  readonly date?: string
  readonly notes?: string | null
  /** Only in the lists of what comes next. */
  readonly repeats?: EventRepeat | null
  readonly related?: { readonly to: string; readonly label: string } | null
}

export interface CalendarDayView {
  readonly iso: string
  readonly label: string
  readonly inMonth: boolean
  readonly isToday: boolean
  readonly events: readonly CalendarEventView[]
}

export interface CalendarData {
  readonly type: EventType | null
  readonly month: string
  readonly monthLabel: string
  readonly previousMonth: string
  readonly nextMonth: string
  readonly thisMonth: string
  readonly monthCount: number
  readonly totalCount: number
  readonly days: readonly CalendarDayView[]
  readonly upcoming: readonly CalendarEventView[]
  /** What to remind of. Absent from an answer cached before the server sent it. */
  readonly reminders?: readonly CalendarEventView[]
  /**
   * Estimated dividends of the next year, without those that are already events. Only in the view
   * the phone opens with; null when they could not be worked out.
   */
  readonly expected?: {
    readonly currency: CurrencyCode
    readonly dividends: readonly ExpectedDividend[]
  } | null
  readonly subjects: {
    readonly holdings: readonly { readonly value: string; readonly label: string }[]
    readonly research: readonly { readonly value: string; readonly label: string }[]
  }
  readonly timeZone: string
}

export interface SettingsData {
  readonly user: MobileUser
  readonly settings: {
    readonly id: number | null
    /** Absent from an answer cached before the server sent it. */
    readonly updatedAt?: string | null
    readonly baseCurrency: CurrencyCode
    readonly priceStaleAfterMinutes: number
    readonly fxStaleAfterHours: number
    readonly manualValueStaleAfterDays: number
    readonly ledgerUpsideBasis: LedgerUpsideBasis
    readonly anchoringStreakThreshold: number
    readonly anchoringFlagEnabled: boolean
    readonly timeZone: string
    /** Absent from an answer cached before the server sent it. */
    readonly targets?: AllocationTargets | null
    /** Absent likewise. */
    readonly driftPoints?: number | null
  }
  /** Where price alerts can be sent. Absent from an answer cached before the server sent it. */
  readonly pushPlatforms?: readonly PushPlatform[]
  readonly tags: readonly { readonly id: number; readonly name: string; readonly color: string }[]
  readonly apiKeys: {
    readonly keys: readonly {
      readonly id: number
      readonly label: string
      readonly scope: ApiKeyScope | null
      readonly keyPrefix: string
      readonly lastUsedAt: string | null
      readonly operationsToday: number
      readonly connection: boolean
    }[]
    readonly connected: boolean
    readonly operationsToday: number
    readonly plan: ApiPlan
  }
  readonly mcpUrl: string
}
