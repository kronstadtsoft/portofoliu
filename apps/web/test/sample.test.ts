import { afterEach, describe, expect, it, vi } from 'vitest'
import { readLanguageFrom } from '../app/i18n/language'
import { SAMPLE as SAMPLE_WORDS } from '../app/i18n/ro/written'
import { sampleWords } from '../app/i18n/written.server'
import { listHoldings, listSnapshotsSince } from '../app/lib/cms-docs.server'
import { docsOf } from '../app/lib/cms-json'
import { cmsReader } from '../app/lib/cms-read.server'
import { readPeriodSummary } from '../app/lib/period-summary.server'
import { computePortfolio } from '../app/lib/portfolio.server'
import { sampleLedger } from '../app/lib/sample/ledger.server'
import { sampleReader } from '../app/lib/sample/reader.server'
import { refuseSampleWrites, showsSample } from '../app/lib/sample/session.server'
import { listTransactions, readWholeReturn } from '../app/lib/transactions.server'

const SAMPLE = '__Host-sample=1'

const asking = (path: string, cookie = SAMPLE, method = 'GET'): Request =>
  new Request(`https://portofoliu.app${path}`, { method, headers: { Cookie: cookie } })

const refusalOf = (request: Request): unknown => {
  try {
    return refuseSampleWrites({ request } as Parameters<typeof refuseSampleWrites>[0], vi.fn())
  } catch (thrown) {
    return thrown
  }
}

describe('the sample ledger', () => {
  const cms = sampleReader(new Date())

  it('adds up: every holding is valued and yesterday is close to today', async () => {
    const { breakdown, previousClose } = await computePortfolio(cms)
    expect(breakdown.unvaluedCount).toBe(0)
    expect(breakdown.netWorth).toBeGreaterThan(0)
    expect(Number(previousClose?.totalValue) / breakdown.netWorth).toBeCloseTo(1, 1)
  })

  it.each(['7d', '30d', 'last-month'] as const)(
    'sums up %s in parts that add up',
    async (period) => {
      const { change: read, recorded } = await readPeriodSummary(cms, period, new Date())
      const change = typeof read === 'string' ? null : read
      const parts = (change?.market ?? 0) + (change?.traded ?? 0) + (change?.revalued ?? 0)
      expect(parts).toBeCloseTo(Number(change?.to) - Number(change?.from), 1)
      expect(change?.leftOut).toEqual([])
      expect([...(change?.up ?? []), ...(change?.down ?? [])].length).toBeGreaterThan(0)
      expect(recorded).not.toBeNull()
    },
  )

  it('compares today with the evening before, not with the start of today', async () => {
    const [latest] = docsOf(await cms.read('/api/snapshots?limit=1&sort=-date'))
    expect(String(latest?.['updatedAt']).slice(0, 10)).toBe(String(latest?.['date']).slice(0, 10))
  })

  it('still sums up when one part cannot be read', async () => {
    const failing = {
      ...cms,
      read: (path: string) =>
        path.startsWith('/api/research?') ? Promise.reject(new Error('down')) : cms.read(path),
    }
    const { notes, change, alerts } = await readPeriodSummary(failing, '7d', new Date())
    expect(notes).toBeNull()
    expect(change).not.toBeNull()
    expect(alerts).not.toBeNull()
  })

  it('has purchases for exactly what is held, so each one has a return', async () => {
    const [holdings, entries] = await Promise.all([listHoldings(cms), listTransactions(cms)])
    for (const { id, name, quantity, costBasis, kind } of holdings) {
      const bought = entries.filter((entry) => entry.holdingId === id && entry.type === 'buy')
      if (kind !== 'cash' && kind !== 'liability') {
        expect(
          bought.reduce((sum, entry) => sum + (entry.quantity ?? 0), 0),
          name,
        ).toBe(quantity)
        expect(
          bought.reduce((sum, entry) => sum + entry.amount, 0),
          name,
        ).toBe(costBasis?.amount)
      }
    }
    expect(await readWholeReturn(cms)).toMatchObject({ leftOut: [], whole: expect.anything() })
  })

  it('answers filters, order and pages as the CMS does', async () => {
    const since = new Date(Date.now() - 250 * 86_400_000).toISOString()
    const days = await listSnapshotsSince(cms, since)
    expect(days).toHaveLength(249)
    expect(days.map(({ date }) => date)).toEqual(days.map(({ date }) => date).sort())
    const page = await cms.read(
      '/api/transactions?where[type][in]=dividend,interest&sort=-date&limit=1',
    )
    expect(page).toMatchObject({ totalDocs: 2, hasNextPage: true })
    expect(docsOf(await cms.read('/api/holdings?where[account][exists]=false'))).toHaveLength(1)
    expect(await cms.readMaybe('/api/holdings/99?depth=0')).toBeNull()
    await expect(cms.read('/api/holdings?where[name][near]=x')).rejects.toThrow()
  })

  it('refuses a write in the shape a form can show', async () => {
    const refused = await cms.fetch('/api/holdings', { method: 'POST', body: '{}' })
    expect(refused.status).toBe(403)
    expect(await refused.json()).toMatchObject({ errors: [{ message: expect.any(String) }] })
  })
})

describe('who sees it', () => {
  it('is a visitor who opened it, never someone with a session', () => {
    expect(showsSample(asking('/'))).toBe(true)
    expect(showsSample(asking('/', ''))).toBe(false)
    expect(showsSample(asking('/', `${SAMPLE}; __Host-payload-token=token`))).toBe(false)
  })

  it.each([
    '/settings',
    '/settings/export',
    '/settings.data',
    '/Settings',
    '/%73ettings',
    '/assistant',
    '/connect?ask=1',
  ])('still asks for a sign-in at %s', (path) => {
    expect(showsSample(asking(path))).toBe(false)
    expect(() => cmsReader({} as Env, asking(path))).toThrow()
  })

  it('sends every form back to its page with a note, before its action runs', () => {
    const back = (path: string) =>
      (refusalOf(asking(path, SAMPLE, 'POST')) as Response).headers.get('Location')
    expect(back('/holdings/new.data')).toBe('/holdings/new?unsaved=1')
    expect(back('/_.data?index')).toBe('/?unsaved=1')
    expect(back('/research?status=owned')).toBe('/research?status=owned&unsaved=1')
    expect(refusalOf(asking('/holdings/new', '__Host-payload-token=token', 'POST'))).toBeUndefined()
    expect(refusalOf(asking('/holdings'))).toBeUndefined()
  })
})

describe('the sample in Romanian', () => {
  afterEach(() => readLanguageFrom(() => 'en'))

  it('leaves none of its own texts in English', () => {
    readLanguageFrom(() => 'ro')
    const left: string[] = []
    const { collections } = sampleLedger(new Date())
    const docs = Object.values(collections).flatMap((rows) => rows())
    expect(docs.length).toBeGreaterThan(0)
    JSON.stringify(sampleWords(docs), (key, value: unknown) => {
      if (typeof value === 'string' && Object.hasOwn(SAMPLE_WORDS, value)) {
        left.push(`${key}: ${value}`)
      }
      return value
    })
    expect(left).toEqual([])
  })
})
