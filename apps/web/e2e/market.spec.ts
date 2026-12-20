import type { APIRequestContext } from '@playwright/test'
import { MARKET_LATEST_PATH } from '@portfolio/shared'
import { cmsRequest, expect, test } from './support/fixtures'
import { createMarketFixtures, type MarketFixtures, runTeardown } from './support/market-fixtures'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  TENANT_PASSWORD,
  type Tenant,
} from './support/tenants'

interface Market {
  readonly prices: readonly { readonly symbol: string; readonly price: number }[]
  readonly fxRates: readonly unknown[]
}

interface World {
  readonly owner: APIRequestContext
  readonly market: MarketFixtures
  readonly alice: Tenant
  readonly bob: Tenant
  readonly key: APIRequestContext
  readonly aliceSymbol: string
  readonly bobSymbol: string
  readonly neverStored: string
}

let built: World | undefined

const world = (): World => {
  if (built === undefined) {
    throw new Error('the two scratch tenants were never created')
  }
  return built
}

async function marketOf(api: APIRequestContext, symbols?: readonly string[]): Promise<Market> {
  const query = symbols === undefined ? '' : `?symbols=${symbols.join(',')}`
  const response = await api.get(`${MARKET_LATEST_PATH}${query}`)
  expect(response.ok(), `the market read answered ${response.status()}`).toBe(true)
  return (await response.json()) as Market
}

const symbolsIn = (market: Market): readonly string[] => market.prices.map((row) => row.symbol)

test.describe.configure({ mode: 'serial' })

test.describe('the latest-market read', () => {
  test.beforeAll(async ({ playwright }) => {
    const run = String(Date.now())
    const owner = await ownerContext(playwright)
    const market = createMarketFixtures(owner)
    let alice: Tenant | undefined
    let bob: Tenant | undefined
    let keyContext: APIRequestContext | undefined
    try {
      const aliceSymbol = `E2EMKTA${run}`
      const bobSymbol = `E2EMKTB${run}`
      for (const [symbol, price] of [
        [aliceSymbol, 11],
        [bobSymbol, 22],
      ] as const) {
        await market.seedPrice({
          symbol,
          price,
          currency: 'EUR',
          source: 'yahoo',
          fetchedAt: new Date().toISOString(),
        })
      }
      alice = await createTenant(playwright, owner, 'market-alice', run)
      bob = await createTenant(playwright, owner, 'market-bob', run)
      await createDoc(alice.api, 'research', {
        company: `${alice.marker} company`,
        status: 'watchlist',
        quoteSymbol: aliceSymbol,
      })
      await createDoc(bob.api, 'research', {
        company: `${bob.marker} company`,
        status: 'watchlist',
        quoteSymbol: bobSymbol,
      })
      const minted = await alice.api.post('/api/api-keys/mint', {
        data: { label: 'Market read', scope: 'read', currentPassword: TENANT_PASSWORD },
      })
      expect(minted.ok(), `minting answered ${minted.status()}`).toBe(true)
      const { key } = (await minted.json()) as { key: string }
      keyContext = await cmsRequest(playwright, { Authorization: `Bearer ${key}` })
      built = {
        owner,
        market,
        alice,
        bob,
        key: keyContext,
        aliceSymbol,
        bobSymbol,
        neverStored: `E2EMKTX${run}`,
      }
    } catch (error) {
      await runTeardown([
        ...(keyContext === undefined ? [] : [() => (keyContext as APIRequestContext).dispose()]),
        ...(bob === undefined ? [] : [() => destroyTenant(owner, bob as Tenant)]),
        ...(alice === undefined ? [] : [() => destroyTenant(owner, alice as Tenant)]),
        () => market.cleanup(),
        () => owner.dispose(),
      ]).catch(() => undefined)
      throw error
    }
  })

  test.afterAll(async () => {
    if (built === undefined) {
      return
    }
    const current = built
    built = undefined
    await runTeardown([
      () => current.key.dispose(),
      () => destroyTenant(current.owner, current.alice),
      () => destroyTenant(current.owner, current.bob),
      () => current.market.cleanup(),
      () => current.owner.dispose(),
    ])
  })

  test('gives a member their own symbol and leaves out a stranger’s', async () => {
    const { alice, aliceSymbol, bobSymbol } = world()
    const market = await marketOf(alice.api, [aliceSymbol, bobSymbol])

    expect(symbolsIn(market)).toEqual([aliceSymbol])
    expect(market.prices[0]?.price).toBe(11)
  })

  test('answers a stranger’s symbol exactly as one never stored', async () => {
    const { alice, bobSymbol, neverStored } = world()

    expect(await marketOf(alice.api, [bobSymbol])).toEqual(await marketOf(alice.api, [neverStored]))
  })

  test('gives a member every symbol they watch when none is named', async () => {
    const { alice, aliceSymbol, bob, bobSymbol } = world()

    expect(symbolsIn(await marketOf(alice.api))).toContain(aliceSymbol)
    expect(symbolsIn(await marketOf(alice.api))).not.toContain(bobSymbol)
    expect(symbolsIn(await marketOf(bob.api))).toEqual([bobSymbol])
  })

  test('holds a personal key to its holder’s symbols', async () => {
    const { aliceSymbol, bobSymbol, key, neverStored } = world()

    expect(symbolsIn(await marketOf(key, [aliceSymbol, bobSymbol]))).toEqual([aliceSymbol])
    expect(await marketOf(key, [bobSymbol])).toEqual(await marketOf(key, [neverStored]))
    expect(symbolsIn(await marketOf(key))).toEqual([aliceSymbol])
  })
})
