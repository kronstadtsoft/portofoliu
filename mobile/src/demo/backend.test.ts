import { describe, expect, test } from 'bun:test'
import { SUMMARY_PERIODS } from '@portfolio/shared'
import { alertScreen } from '@/lib/alerts'
import { type ApiClient, createApiClient } from '@/lib/api'
import { createDemo, DEMO_SESSION, isDemo } from './backend'

const NOW = new Date('2027-01-10T09:00:00.000Z')

const open = (clock = () => NOW): ApiClient =>
  createApiClient({
    fetchImpl: createDemo(clock),
    getSession: () => DEMO_SESSION,
    onSessionUpdated: () => {
      throw new Error('a demo is never renewed')
    },
    onSessionEnded: () => {
      throw new Error('a demo never expires')
    },
  })

const rowsOf = async (api: ApiClient) => {
  const { shaped } = await api.getHoldings('account')
  return shaped.groups.flatMap((group) => group.rows)
}

import { CURRENCY_CODES } from '@portfolio/shared'

describe('the demo ledger', () => {
  test('uses an address that no server can have', () => {
    expect(isDemo(DEMO_SESSION.origin)).toBe(true)
    expect(isDemo(`${DEMO_SESSION.origin}/api/mobile/dashboard`)).toBe(true)
    expect(isDemo('https://portofoliu.app/api/mobile/dashboard')).toBe(false)
    expect(isDemo(`${DEMO_SESSION.origin}.example.com/api/mobile/dashboard`)).toBe(false)
  })

  test('opens with every holding valued and a trend that ends near today', async () => {
    const data = await open().getDashboard('30d')
    expect(data.unvaluedCount).toBe(0)
    expect(data.staleCount).toBe(1)
    expect(data.netWorth).toBeCloseTo(data.grossAssets - data.totalLiabilities, 2)
    expect(data.history?.points).toHaveLength(29)
    expect(Math.abs(data.dayChangePct ?? 100)).toBeLessThan(1)
    expect(data.targets?.length).toBeGreaterThan(0)
  })

  test('groups add up to the same total in both views', async () => {
    const api = open()
    for (const mode of ['account', 'category'] as const) {
      const { shaped } = await api.getHoldings(mode)
      const sum = shaped.groups.reduce((total, group) => total + group.subtotal, 0)
      expect(sum).toBeCloseTo(shaped.total, 2)
    }
  })

  test('adds, changes, closes and deletes a holding', async () => {
    const api = open()
    const before = (await api.getDashboard('30d')).netWorth
    await api.createHolding({
      requestId: 'r',
      name: 'Car',
      kind: 'other',
      account: null,
      valuation: 'manual',
      symbol: null,
      quantity: 1,
      notes: null,
      costBasis: { amount: null, currency: null, asOf: null },
      manualValue: { amount: 9000, currency: 'EUR', asOf: NOW.toISOString() },
    })
    expect((await api.getDashboard('30d')).netWorth).toBeCloseTo(before + 9000, 2)
    const car = (await rowsOf(api)).find((row) => row.name === 'Car')
    const id = car?.id ?? 0
    await api.updateHolding(id, {
      manualValue: { amount: 8000, currency: 'EUR', asOf: NOW.toISOString() },
    })
    expect((await api.getDashboard('30d')).netWorth).toBeCloseTo(before + 8000, 2)
    await api.updateHolding(id, { closedAt: NOW.toISOString() })
    expect((await api.getDashboard('30d')).netWorth).toBeCloseTo(before, 2)
    expect((await api.getHoldings('account')).shaped.closedCount).toBe(1)
    await api.deleteHolding(id)
    expect((await api.getHoldings('account')).shaped.closedCount).toBe(0)
  })

  test('archiving an account closes its holdings, and deleting one releases them', async () => {
    const api = open()
    await api.updateAccount(2, { archived: true })
    expect((await api.getHoldings('account')).shaped.closedCount).toBe(1)
    await api.deleteAccount(3)
    const { shaped } = await api.getHoldings('account')
    const direct = shaped.groups.find((group) => group.key === 'account:direct')
    expect(direct?.rows.map((row) => row.name)).toContain('Apartment')
  })

  test('records a trade, and says why one is refused', async () => {
    const api = open()
    const before = await api.getHoldingTransactions(2)
    expect(before.count).toBe(3)
    expect(before.read.ok).toBe(true)
    const trade = { holding: 2, currency: 'EUR', date: '2027-01-08T00:00:00.000Z', notes: null }
    await api.createTransaction({
      ...trade,
      type: 'sell',
      quantity: 80,
      amount: 5200,
      changesHolding: true,
    })
    const { holdings } = await api.getHoldings('account')
    expect(holdings.find(({ id }) => id === 2)?.quantity).toBe(100)
    expect((await api.getHoldingTransactions(2)).read.ok).toBe(true)
    const tooMany = { ...trade, type: 'sell', quantity: 500, amount: 1, changesHolding: true }
    await expect(api.createTransaction(tooMany)).rejects.toMatchObject({ code: 'trade-too-many' })
    const dollars = { ...trade, type: 'buy', quantity: 1, amount: 60, currency: 'USD' }
    await api.createTransaction({ ...dollars, changesHolding: true })
    const after = await api.getHoldingTransactions(2)
    expect(after.count).toBe(5)
    expect(after.read).toMatchObject({
      ok: true,
      performance: { currency: 'EUR', converted: true },
    })
  })

  test('adds the returns of the holdings up, and names those without a purchase', async () => {
    const { whole, counted, leftOut } = await open().getWholeReturn(null, 'en')
    expect(counted.length).toBeGreaterThan(0)
    expect(leftOut.every(({ gap }) => gap === 'no-trades')).toBe(true)
    const sum = counted.reduce((total, row) => total + row.total, 0)
    expect(whole?.total).toBeCloseTo(sum, 1)
  })

  test('splits stocks and funds by sector and country, in the language of the app', async () => {
    const api = open()
    const before = await api.getExposure('ro')
    expect(before.sectors.parts.map(({ label }) => label)).toContain('Tehnologie')
    expect(before.countries.parts[0]?.label).toBe('Statele Unite ale Americii')
    const written = before.countries.parts.reduce((sum, { value }) => sum + value, 0)
    expect(written + before.countries.unknown).toBeCloseTo(before.total, 2)
    const [todo] = before.missing
    expect(todo?.lacks).toEqual(['sectors', 'countries'])
    const id = todo?.id ?? 0

    await api.saveHoldingExposure(id, { sectors: 'technology', countries: 'US' })
    const after = await api.getExposure('en')
    expect(after.missing.map((row) => row.id)).not.toContain(id)
    const { written: fields } = await api.getHoldingExposure(id, 'en')
    expect(fields.map(({ text }) => text)).toEqual(['technology', 'US'])
    const fund = await api.getHoldingExposure(1, 'en')
    expect(fund.written[0]).toMatchObject({ options: null, borrowed: false })
    expect(fund.written[0]?.text).toStartWith('Technology 26\n')
    await expect(api.saveHoldingExposure(1, { sectors: '', countries: '' })).rejects.toMatchObject({
      code: 'exposure-sample',
    })
  })

  test('offers a dividend until it is recorded or skipped', async () => {
    for (const settle of ['record', 'skip'] as const) {
      const api = open()
      expect((await api.getDashboard('30d')).dividendCount).toBe(1)
      const [due] = (await api.getHoldings('account')).dividends ?? []
      if (due === undefined) {
        throw new Error('no dividend is offered')
      }
      expect(due).toMatchObject({ holdingId: 2, units: 180, amount: 225 })
      expect((await api.getHoldingTransactions(2)).dividends).toEqual([due])
      await (settle === 'skip'
        ? api.skipDividend(due)
        : api.createTransaction({
            holding: due.holdingId,
            type: 'dividend',
            date: `${due.day}T00:00:00.000Z`,
            amount: 200,
            currency: 'EUR',
          }))
      expect((await api.getHoldings('account')).dividends).toEqual([])
      expect((await api.getDashboard('30d')).dividendCount).toBe(0)
    }
  })

  test('confirms a value written by hand', async () => {
    const api = open()
    await api.confirmHoldingValue(7, null)
    expect((await api.getDashboard('30d')).staleCount).toBe(0)
  })

  test('sorts and searches notes, and asks for an outdated buy zone to be confirmed', async () => {
    const api = open()
    const { entries } = await api.getResearch({ sort: '-margin' })
    expect(entries.map((entry) => entry.ticker)).toEqual(['NWR', 'MDW', 'HRBR'])
    expect((await api.getResearch({ q: 'meadow' })).entries).toHaveLength(1)
    expect((await api.getResearchDetail(1)).buyZone?.stale).toBe(false)
    expect((await api.getResearchDetail(2)).buyZone?.stale).toBe(true)
    await api.confirmBuyZone(2)
    expect((await api.getResearchDetail(2)).buyZone?.stale).toBe(false)
    await api.updateResearch(2, { intrinsicValue: { valuePerShare: 150, currency: 'USD' } })
    expect((await api.getResearchDetail(2)).buyZone?.stale).toBe(true)
  })

  test('logs an update and keeps alerts with what they watch', async () => {
    const api = open()
    await api.addResearchUpdate(3, { note: 'Visited a shop.', date: '2027-01-10' })
    expect((await api.getResearchDetail(3)).updates[0]?.note).toBe('Visited a shop.')
    await api.createAlert(
      { rule: 'crosses-below', threshold: 100, currency: 'EUR', holding: 1 },
      'en',
    )
    const { alerts } = await api.getHoldingAlerts(1)
    expect(alerts.rows).toHaveLength(1)
    await api.updateAlert(alerts.rows[0]?.id ?? 0, { active: false })
    expect((await api.getHoldingAlerts(1)).alerts.rows[0]?.paused).toBe(true)
    await api.acknowledgeAlerts([1])
    expect((await api.getDashboard('30d')).inbox.rows).toHaveLength(0)
  })

  test('shows a new event on its day and links it to its holding', async () => {
    const api = open()
    await api.createEvent({
      title: 'Read the report',
      date: '2027-01-20T00:00:00.000Z',
      type: 'checkpoint',
      holding: 1,
      research: null,
      notes: null,
    })
    const month = await api.getCalendar('2027-01')
    const event = month.days.find((day) => day.iso === '2027-01-20')?.events[0]
    expect(event?.related?.label).toBe('World Index Fund')
    expect((await api.getEvent(event?.id ?? 0)).holdingId).toBe(1)
    expect(month.subjects.holdings[0]?.value).toBe('holding:1')
  })

  test('adds the next one of a repeating event, once', async () => {
    const api = open()
    const review = (await api.getCalendar()).upcoming.find(({ repeats }) => repeats !== null)
    const { id, title, iso = '' } = review ?? { id: 0, title: '' }
    await api.updateEvent(id, { done: true })
    await api.updateEvent(id, { done: false })
    await api.updateEvent(id, { done: true })
    const same = ((await api.getCalendar()).reminders ?? []).filter((one) => one.title === title)
    expect(same.map(({ repeats }) => repeats)).toEqual(['half-yearly'])
    expect((same[0]?.iso ?? '') > iso).toBe(true)
  })

  test('changes the base currency and removes the targets', async () => {
    const api = open()
    await api.updateSettings({ baseCurrency: 'USD', allocationTargets: null })
    const data = await api.getDashboard('30d')
    expect(data.baseCurrency).toBe('USD')
    expect(data.unvaluedCount).toBe(0)
    expect(data.targets).toBeNull()
    expect(data.history?.points).toHaveLength(0)
  })

  test('adds the shares inside a fund to those owned directly', async () => {
    const { look, total } = await open().getExposure('en')
    const rail = look?.companies.find(({ name }) => name === 'Northwind Rail')
    expect(rail?.direct).toBeCloseTo(180 * 64.8)
    expect(rail?.value).toBeCloseTo(180 * 64.8 + 420 * 118.4 * 0.011)
    expect(look?.compared).toBe(1)
    expect(look?.companies.reduce((sum, { value }) => sum + value, 0)).toBeLessThan(total)
  })

  test('expects the dividends of the next year, until one is an event', async () => {
    const api = open()
    const before = (await api.getCalendar()).expected?.dividends ?? []
    const [next] = before
    expect(before.length).toBeGreaterThan(1)
    expect((await api.getCalendar('2027-02')).expected).toBeUndefined()

    await api.createEvent({
      requestId: 'r',
      title: 'Announced',
      date: `${next?.day}T00:00:00.000Z`,
      type: 'ex-dividend',
      holding: next?.holdingId,
      research: null,
      notes: null,
    })
    expect((await api.getCalendar()).expected?.dividends).toEqual(before.slice(1))
  })

  test('lists every transaction, with the income that came and that is expected', async () => {
    const data = await open().getActivity(false, 'en')
    expect(data.count).toBe(5)
    expect(data.entries[0]?.type).toBe('dividend')
    expect(data.income?.lastYear).toBe(216)
    expect(data.expected?.holdings.map(({ name }) => name)).toEqual([
      'Northwind Rail',
      'Harbor Software',
    ])
    expect(data.expected?.holdings[0]?.amount).toBeCloseTo(180 * 2.45)
    expect(data.expected?.unknown.map(({ name }) => name)).toEqual(['Government bond 2031'])
  })

  test('shows each account with its own holdings and return', async () => {
    const api = open()
    const { accounts } = await api.getAccounts()
    const figures = await Promise.all(
      [...accounts.map(({ id }) => id), 'direct' as const].map((scope) =>
        api.getAccount(scope, 'en'),
      ),
    )
    const { shaped } = await api.getHoldings('account')
    const worth = figures.reduce((sum, one) => sum + one.worth.subtotal, 0)
    expect(worth).toBeCloseTo(shaped.total)
    const broker = figures.find(({ whole }) => whole !== null)
    const answer = await api.getWholeReturn(broker?.account?.id ?? 'direct', 'en')
    expect(answer.whole).toEqual(broker?.whole ?? null)
    await expect(api.getAccount(999, 'en')).rejects.toThrow('no longer here')
  })

  test('follows the return from day to day, with prices that agree with the trades', async () => {
    const api = open()
    const { overTime } = await api.getReturnOverTime({ period: '3m', lang: 'en' })
    expect(overTime?.withoutPrices).toEqual([])
    expect(overTime?.period).toBe('3m')
    expect(overTime?.trend.length).toBeGreaterThan(30)
    expect(overTime?.trend.at(-1)?.own).toBeCloseTo(
      overTime?.periods.find(({ key }) => key === '3m')?.total ?? Number.NaN,
    )
    expect(await api.getWholeReturn(null, 'en')).toMatchObject({ overTime: null })
  })

  test('values everything in every base currency', async () => {
    const api = open()
    for (const baseCurrency of CURRENCY_CODES) {
      await api.updateSettings({ baseCurrency })
      expect((await api.getDashboard('30d')).unvaluedCount).toBe(0)
    }
  })

  test('a refresh brings old prices up to date', async () => {
    let now = NOW
    const api = open(() => now)
    now = new Date(NOW.getTime() + 3 * 3_600_000)
    expect((await api.getDashboard('30d')).staleCount).toBeGreaterThan(1)
    await api.refreshPrices()
    expect((await api.getDashboard('30d')).staleCount).toBe(1)
  })

  test('an archived account takes no open holding', async () => {
    const api = open()
    await api.updateAccount(2, { archived: true })
    await expect(api.updateHolding(6, { closedAt: null })).rejects.toThrow('archived')
  })

  test('deleting a record takes its events and fired alerts with it', async () => {
    const api = open()
    await api.deleteHolding(7)
    await api.deleteResearch(1)
    const { upcoming } = await api.getCalendar()
    expect(upcoming.map((event) => event.title)).not.toContain('Update the apartment value')
    expect((await api.getDashboard('30d')).inbox.rows).toHaveLength(0)
  })

  test('dates a quick update that names no day', async () => {
    const api = open()
    await api.addResearchUpdate(1, { note: 'Quick.' })
    expect((await api.getResearchDetail(1)).updates[0]?.date).toBe(NOW.toISOString())
  })

  test('exports a ZIP that other programs can open', async () => {
    const { bytes, filename } = await open().downloadExportBytes()
    const path = `${process.env['TMPDIR'] ?? '/tmp'}/${filename}`
    await Bun.write(path, bytes)
    const python =
      'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip(), len(z.namelist()))'
    const run = Bun.spawnSync(['python3', '-c', python, path])
    expect(run.stdout.toString().trim()).toBe('None 10')
  })

  test('opens the sample document, and refuses a record that is gone', async () => {
    const api = open()
    const { bytes, filename } = await api.downloadArtifactBytes(1, '')
    expect(filename).toBe('northwind-rail-notes.txt')
    expect(new TextDecoder().decode(bytes)).toStartWith('Sample document.')
    await api.deleteResearch(1)
    await expect(api.getResearchDetail(1)).rejects.toThrow('no longer here')
  })

  test('finds a few listings by name or ISIN, without the internet', async () => {
    const api = open()
    const symbols = async (typed: string) =>
      (await api.findInstruments(typed)).matches.map(({ symbol }) => symbol)
    expect(await symbols('transilvania')).toEqual(['TLV.RO'])
    expect(await symbols('IE00B5BMR087')).toEqual(['SXR8.DE', 'CSPX.L'])
    expect(await symbols('nothing like it')).toEqual([])
  })

  test('deletes the membership only for the address on screen', async () => {
    const api = open()
    await expect(api.deleteMembership('someone@example.com', '')).rejects.toThrow('sign in with')
    expect(await api.deleteMembership('demo@example.com', '')).toEqual({ ok: true })
  })

  test('starts afresh each time', async () => {
    const first = open()
    await first.deleteHolding(1)
    expect((await rowsOf(open())).some((row) => row.id === 1)).toBe(true)
  })
})

test('the methodology of the sample can be changed, started again and deleted', async () => {
  const api = open()
  const [first] = (await api.getMethodology('en')).documents
  const id = first?.id ?? 0
  await api.updateMethodology(id, { title: 'My rules' })
  const { document, versions } = await api.getMethodologyHistory(id, 'en')
  expect(document.title).toBe('My rules')
  expect(document.body).toEqual(first?.body)
  expect(versions.length).toBe(3)

  // A new document is the current one, which archives the one before it.
  const started = await api.startMethodology('skeleton')
  const statuses = new Map(
    (await api.getMethodology('en')).documents.map((one) => [one.id, one.status]),
  )
  expect(statuses.get(started.id ?? 0)).toBe('current')
  expect(statuses.get(id)).toBe('archived')
  await api.deleteMethodology(id)
  expect((await api.getMethodology('en')).documents.map((one) => one.id)).toEqual([started.id ?? 0])
})

test('a new value for a company of the sample stands in its timeline with its reason', async () => {
  const api = open()
  const revisions = async () => (await api.getResearchDetail('1')).timeline?.revisions ?? []
  const before = await revisions()
  await api.updateResearch('1', {
    intrinsicValue: { valuePerShare: 95, currency: 'EUR', asOf: null },
    revisionReason: 'A new line opened.',
  })
  const after = await revisions()
  expect(after.slice(0, -1)).toEqual([...before])
  expect(after.at(-1)).toMatchObject({ value: 95, reason: 'A new line opened.' })
})

test('sums up a period in parts that add up', async () => {
  const api = open()
  for (const period of SUMMARY_PERIODS) {
    const { change, recorded, eventsUntil } = await api.getSummary(period)
    if (change === null || change === 'no-start') {
      throw new Error('The demo has every day.')
    }
    expect(change.market + change.traded + change.revalued).toBeCloseTo(change.to - change.from, 1)
    expect(change.leftOut).toEqual([])
    expect(change.up.length + change.down.length).toBeGreaterThan(0)
    expect(recorded).not.toBeNull()
    expect(eventsUntil === null).toBe(period === 'last-month')
  }
})

test('a sale of everything, a new holding and a new value each count in the summary', async () => {
  const api = open()
  const inParts = async () => {
    const { change } = await api.getSummary('7d')
    if (change === null || change === 'no-start') {
      throw new Error('The demo has every day.')
    }
    return change
  }
  const before = await inParts()
  const { history } = await api.getDashboard('30d')
  expect(history?.points.map(({ value }) => value)).toContain(before.from)

  const rail = (await api.getHoldings('account')).holdings.find(({ id }) => id === 2)
  const sale = { holding: 2, type: 'sell', quantity: rail?.quantity, amount: 11_000 }
  const date = NOW.toISOString()
  await api.createTransaction({ ...sale, currency: 'EUR', date, changesHolding: true })
  const sold = await inParts()
  expect(sold.from).toBeCloseTo(before.from, 1)
  expect(sold.traded).toBeLessThan(-10_000)

  await api.updateHolding(7, { manualValue: { amount: 200_000, currency: 'EUR', asOf: date } })
  const revalued = await inParts()
  expect(revalued.from).toBeCloseTo(before.from, 1)
  expect(revalued.revalued - sold.revalued).toBeCloseTo(35_000, 1)
  expect(revalued.market + revalued.traded + revalued.revalued).toBeCloseTo(
    revalued.to - revalued.from,
    1,
  )
})

test('every alert is on one list, and a cleared one moves below', async () => {
  const api = open()
  const { inbox, watched, cleared } = await api.getAlerts()
  expect(watched.length).toBeGreaterThan(0)
  expect(watched.every(({ rows, to }) => rows.length > 0 && alertScreen(to) !== null)).toBe(true)
  expect(cleared.rows).toEqual([])

  const ids = inbox.rows.map(({ id }) => id)
  await api.acknowledgeAlerts(ids)
  const after = await api.getAlerts()
  expect(after.inbox.rows).toEqual([])
  expect(after.cleared.rows.map(({ id }) => id)).toEqual(ids)

  await api.updateSettings({ driftPoints: 5 })
  expect((await api.getAlerts()).driftPoints).toBe(5)
  await api.updateSettings({ allocationTargets: null, driftPoints: null })
  expect((await api.getAlerts()).driftPoints).toBeNull()
})
