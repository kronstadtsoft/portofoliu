import type { CurrencyCode, FxSource, PriceSource } from '@portfolio/shared'

interface PriceInput {
  readonly symbol: string
  readonly price: number
  readonly currency: CurrencyCode
  readonly source: PriceSource
  readonly fetchedAt: string
  readonly checkedAt: string
  readonly splitAt?: string
  readonly splitRatio?: number
  readonly dividendDay?: string
  readonly dividendAmount?: number
}

interface FxRateInput {
  readonly base: CurrencyCode
  readonly quote: CurrencyCode
  readonly rate: number
  readonly source: FxSource
  readonly fetchedAt: string
  readonly checkedAt: string
}

interface SnapshotInput {
  readonly owner: number
  readonly date: string
  readonly baseCurrency: CurrencyCode
  readonly totalValue: number
  readonly valuedCount: number
  readonly unvaluedCount: number
  readonly breakdown: unknown
}

interface FetchLogInput {
  readonly symbol: string
  readonly source: string
  readonly ok: boolean
  readonly message: string
  readonly at: string
}

export type { FetchLogInput, FxRateInput, PriceInput, SnapshotInput }
