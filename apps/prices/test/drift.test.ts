import { computeNetWorth, type NetWorthBreakdown, type NetWorthHolding } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import type { CmsClient } from '../src/cms'
import type { UserSettingsDoc } from '../src/cmsTypes'
import { reportDrift } from '../src/drift'

const NOW = new Date('2027-01-10T12:00:00.000Z')

const settings: UserSettingsDoc = {
  owner: 7,
  ownerEmail: null,
  baseCurrency: 'EUR',
  priceStaleAfterMinutes: 90,
  fxStaleAfterHours: 24,
  manualValueStaleAfterDays: 120,
  targets: { equities: 60, cash: 40 },
  driftPoints: 5,
}

const holding = (id: number, kind: 'fund' | 'cash', amount: number | null): NetWorthHolding => ({
  id,
  name: kind,
  kind,
  valuation: amount === null ? 'price-feed' : 'manual',
  accountId: null,
  symbol: amount === null ? 'NEW' : null,
  quantity: 1,
  unitMultiplier: null,
  manualValue: amount === null ? null : { amount, currency: 'EUR', asOf: NOW.toISOString() },
  closedAt: null,
  lifecycle: 'active',
})

const worth = (fund: number, cash: number, unpriced = false): NetWorthBreakdown =>
  computeNetWorth({
    baseCurrency: 'EUR',
    holdings: [
      holding(1, 'fund', fund),
      holding(2, 'cash', cash),
      ...(unpriced ? [holding(3, 'fund', null)] : []),
    ],
    prices: [],
    fxRates: [],
    thresholds: settings,
    asOf: NOW,
  })

const inbox = (already: readonly string[] = []) => {
  const messages = [...already]
  const asked: string[] = []
  const cms = {
    listUnlinkedMessages: (_owner: number, since: string) => {
      asked.push(since)
      return Promise.resolve([...messages])
    },
    createDriftEvent: ({ message }: { message: string }) => {
      messages.push(message)
      return Promise.resolve()
    },
  } as unknown as CmsClient
  return { cms, messages, asked }
}

describe('reportDrift', () => {
  it('says once what is too far from its target, until the repeat is due', async () => {
    const { cms, messages, asked } = inbox(['Moved by hand'])
    const errors: string[] = []
    expect(await reportDrift(cms, settings, worth(700, 300), NOW, errors)).toBe(2)
    expect(await reportDrift(cms, settings, worth(720, 280), NOW, errors)).toBe(0)
    expect(messages).toHaveLength(3)
    expect(messages[1]).toBe('Stocks and funds: 10.0 points above the target of 60%')
    expect(asked[0]).toBe('2026-12-11T12:00:00.000Z')
    expect(await reportDrift(cms, settings, worth(500, 500), NOW, errors)).toBe(2)
    expect(errors).toEqual([])
  })

  it('asks the CMS nothing while everything is near, unset or not yet priced', async () => {
    const { cms, asked } = inbox()
    for (const [with_, breakdown] of [
      [settings, worth(620, 380)],
      [{ ...settings, driftPoints: null }, worth(900, 100)],
      [{ ...settings, targets: null }, worth(900, 100)],
      [settings, worth(900, 100, true)],
    ] as const) {
      expect(await reportDrift(cms, with_, breakdown, NOW, [])).toBe(0)
    }
    expect(asked).toEqual([])
  })

  it('reports a CMS that does not answer, and goes on', async () => {
    const cms = {
      listUnlinkedMessages: () => Promise.reject(new Error('down')),
    } as unknown as CmsClient
    const errors: string[] = []
    expect(await reportDrift(cms, settings, worth(900, 100), NOW, errors)).toBe(0)
    expect(errors).toEqual(['drift alert: down'])
  })
})
