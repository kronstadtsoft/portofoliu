import type { APIRequestContext } from '@playwright/test'
import { assertSafeCmsWrite, createDoc } from './tenants'

export type GlobalMarketCollection =
  | 'prices'
  | 'fx-rates'
  | 'market-history'
  | 'price-history'
  | 'price-fetch-log'

interface TrackedRow {
  readonly collection: GlobalMarketCollection
  readonly id: number
}

export interface MarketFixtures {
  readonly seedPrice: (body: Record<string, unknown>) => Promise<number>
  readonly seedFxRate: (body: Record<string, unknown>) => Promise<number>
  readonly seedPriceFetchLog: (body: Record<string, unknown>) => Promise<number>
  readonly seed: (
    collection: GlobalMarketCollection,
    body: Record<string, unknown>,
  ) => Promise<number>
  readonly track: (collection: GlobalMarketCollection, id: number) => void
  readonly count: number
  readonly cleanup: () => Promise<void>
}

const NOT_FOUND = 404

/**
 * Tracks every global market-data row (`prices`, `fx-rates`, `market-history`, `price-history`, `price-fetch-log`) seeded by an E2E
 * suite so `cleanup()` deletes them all reliably — even when a test fails mid-run or `beforeAll`
 * throws before completing.
 */
export function createMarketFixtures(owner: APIRequestContext): MarketFixtures {
  const tracked: TrackedRow[] = []

  async function seed(
    collection: GlobalMarketCollection,
    body: Record<string, unknown>,
  ): Promise<number> {
    const id = await createDoc(owner, collection, body)
    tracked.push({ collection, id })
    return id
  }

  async function cleanup(): Promise<void> {
    if (tracked.length === 0) {
      return
    }
    assertSafeCmsWrite()
    const pending = tracked.splice(0, tracked.length).reverse()
    const failed: TrackedRow[] = []
    const errors: string[] = []
    for (const row of pending) {
      try {
        const removed = await owner.delete(`/api/${row.collection}/${row.id}`)
        if (!removed.ok() && removed.status() !== NOT_FOUND) {
          failed.push(row)
          errors.push(
            `DELETE /api/${row.collection}/${row.id} answered ${removed.status()}: ${await removed.text()}`,
          )
        }
      } catch (error) {
        failed.push(row)
        errors.push(`DELETE /api/${row.collection}/${row.id} threw: ${String(error)}`)
      }
    }
    if (failed.length > 0) {
      tracked.push(...failed.reverse())
      throw new Error(`Failed to clean up global E2E market fixtures:\n${errors.join('\n')}`)
    }
  }

  return {
    seedPrice: (body) => seed('prices', body),
    seedFxRate: (body) => seed('fx-rates', body),
    seedPriceFetchLog: (body) => seed('price-fetch-log', body),
    seed,
    track: (collection, id) => {
      tracked.push({ collection, id })
    },
    get count() {
      return tracked.length
    },
    cleanup,
  }
}

/**
 * Runs every teardown step in order, even when an earlier step throws, and rethrows the first
 * error afterward so global market fixtures are never leaked by a mid-teardown failure.
 */
export async function runTeardown(steps: readonly (() => Promise<void>)[]): Promise<void> {
  let firstError: unknown
  let hasError = false
  for (const step of steps) {
    try {
      await step()
    } catch (error) {
      if (!hasError) {
        firstError = error
        hasError = true
      }
    }
  }
  if (hasError) {
    throw firstError
  }
}
