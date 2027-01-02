import type { NetWorthPrice } from '@portfolio/shared'
import { describe, expect, it, vi } from 'vitest'
import { alertCursorKey } from '../src/alertCursor'
import type { PendingFiring } from '../src/alertRetry'
import {
  ACKNOWLEDGED_EVENT_RETENTION_DAYS,
  type AlertStageInput,
  evaluateAlerts,
  pruneAcknowledgedEvents,
  symbolsNeedingCloses,
} from '../src/alertsEval'
import type { AlertDoc, AlertEventInput, PushDeviceDoc } from '../src/cmsAlerts'
import type { HoldingDoc, PriceDoc, ResearchDoc } from '../src/cmsTypes'
import { createFakeMailer, type FakeMailer } from './fakes/bindings'
import { alertDoc, fakeCms, holdingDoc, researchDoc } from './fakes/cms'

const NOW = new Date('2026-08-05T12:00:00.000Z')

const OWNER = 7

const priced = (symbol: string, price: number): NetWorthPrice => ({
  symbol,
  price,
  currency: 'EUR',
  fetchedAt: NOW.toISOString(),
  checkedAt: NOW.toISOString(),
  source: 'yahoo',
})

const stored = (symbol: string, price: number): PriceDoc => ({
  id: 1,
  symbol,
  price,
  currency: 'EUR',
  source: 'yahoo',
  fetchedAt: '2026-08-04T12:00:00.000Z',
  checkedAt: '2026-08-04T12:15:00.000Z',
})

const zonedNote = (over: Partial<ResearchDoc> = {}): ResearchDoc =>
  researchDoc({
    id: 1,
    quoteSymbol: 'ASML.AS',
    buyZone: { low: 100, high: 120, currency: 'EUR', stale: false },
    ...over,
  })

const EARLIER = '2026-08-05T11:45:00.000Z'

const owed = (): PendingFiring => ({
  owner: OWNER,
  alert: 1,
  firedAt: EARLIER,
  message: 'ASML.AS entered the buy zone at 110.00 EUR',
  price: 110,
  currency: 'EUR',
  link: '/research/1',
})

interface Scene {
  readonly alerts: readonly AlertDoc[]
  readonly research?: readonly ResearchDoc[]
  readonly holdings?: readonly HoldingDoc[]
  readonly prices?: ReadonlyMap<string, NetWorthPrice>
  readonly previous?: ReadonlyMap<string, PriceDoc>
  readonly closes?: ReadonlyMap<string, PriceDoc>
  readonly emailLanguage?: 'en' | 'ro'
  readonly ownerEmail?: string | null
  readonly failCreateAlertEvent?: boolean
  readonly failMarkAlertFired?: boolean
  readonly refuseCreateAlertEvent?: boolean
  readonly retries?: readonly PendingFiring[]
  readonly storedEvents?: readonly AlertEventInput[]
  readonly devices?: readonly PushDeviceDoc[]
  readonly secrets?: Partial<Env>
}

const freshKey = async (): Promise<string> => {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
  ])) as CryptoKeyPair
  const bytes = (await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer

  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
}

const stage = (scene: Scene) => {
  const cms = fakeCms({
    failCreateAlertEvent: scene.failCreateAlertEvent ?? false,
    failMarkAlertFired: scene.failMarkAlertFired ?? false,
    refuseCreateAlertEvent: scene.refuseCreateAlertEvent ?? false,
    storedEvents: scene.storedEvents ?? [],
    devices: scene.devices ?? [],
  })
  const mailer: FakeMailer = createFakeMailer()
  const env = {
    EMAIL: mailer.binding,
    MEMBER_MAIL_FROM: 'no-reply@portofoliu.app',
    ...scene.secrets,
  } as Env
  const input: AlertStageInput = {
    cms: cms.client,
    owner: OWNER,
    ownerEmail: scene.ownerEmail === undefined ? 'member@example.invalid' : scene.ownerEmail,
    emailLanguage: scene.emailLanguage ?? 'en',
    alerts: scene.alerts,
    research: new Map((scene.research ?? [zonedNote()]).map((note) => [note.id, note])),
    holdings: new Map((scene.holdings ?? []).map((holding) => [holding.id, holding])),
    prices: scene.prices ?? new Map([['ASML.AS', priced('ASML.AS', 110)]]),
    previous: scene.previous ?? new Map([['ASML.AS', stored('ASML.AS', 130)]]),
    closes: scene.closes ?? new Map<string, PriceDoc>(),
    retries: scene.retries ?? [],
    now: NOW,
  }

  return { cms, mailer, run: () => evaluateAlerts(env, input) }
}

describe('evaluateAlerts', () => {
  it('records the event, stamps the cooldown and sends exactly one mail', async () => {
    const { cms, mailer, run } = stage({ alerts: [alertDoc()] })
    const result = await run()

    expect(result).toMatchObject({ evaluated: 1, fired: 1, mailed: true, errors: [] })
    expect(cms.events).toEqual([
      {
        owner: OWNER,
        alert: 1,
        firedAt: NOW.toISOString(),
        message: 'ASML.AS entered the buy zone at 110.00 EUR',
        price: 110,
        currency: 'EUR',
      },
    ])
    expect(cms.fired).toEqual([{ id: 1, firedAt: NOW.toISOString() }])
    expect(mailer.sent).toHaveLength(1)
    expect(mailer.sent[0]?.subject).toBe('Portofoliu: 1 price alert')
  })

  it('sends to the phones beside the mail, and forgets one that takes no more', async () => {
    const gone = vi.fn(() => Promise.resolve(new Response('{}', { status: 410 })))
    vi.stubGlobal('fetch', gone)
    const { cms, mailer, run } = stage({
      alerts: [alertDoc()],
      devices: [{ id: 9, platform: 'ios', token: 'a'.repeat(64), locale: 'en' }],
      secrets: { APNS_KEY: await freshKey(), APNS_KEY_ID: 'KEY', APNS_TEAM_ID: 'TEAM' },
    })
    const result = await run()
    vi.unstubAllGlobals()

    expect(gone).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({ fired: 1, mailed: true, pushed: 0, errors: [] })
    expect(mailer.sent).toHaveLength(1)
    expect(cms.forgotten).toEqual([9])
  })

  it('writes the mail in the language of the member', async () => {
    const { mailer, cms, run } = stage({ alerts: [alertDoc()], emailLanguage: 'ro' })
    await run()

    expect(mailer.sent[0]?.subject).toBe('Portofoliu: o alertă de preț')
    expect(mailer.sent[0]?.text).toContain(
      'ASML.AS a intrat în zona de cumpărare, la 110,00\u00A0EUR',
    )
    expect(mailer.sent[0]?.text).not.toMatch(/price alerts|inbox|quiet/u)
    // What is stored stays as the pages and the phone read it.
    expect(cms.events[0]?.message).toBe('ASML.AS entered the buy zone at 110.00 EUR')
  })

  it('batches every alert of a tenant into one mail, not one each', async () => {
    const { mailer, run } = stage({
      alerts: [
        alertDoc({ id: 1 }),
        alertDoc({ id: 2, rule: 'crosses-below', threshold: 120, currency: 'EUR' }),
        alertDoc({ id: 3, rule: 'crosses-above', threshold: 5000, currency: 'EUR' }),
      ],
    })
    const result = await run()

    expect(result.fired).toBe(2)
    expect(mailer.sent).toHaveLength(1)
    expect(mailer.sent[0]?.subject).toBe('Portofoliu: 2 price alerts')
    expect(mailer.sent[0]?.text).toContain('entered the buy zone')
    expect(mailer.sent[0]?.text).toContain('crossed below')
  })

  it('sends nothing when no rule fired', async () => {
    const { cms, mailer, run } = stage({
      alerts: [alertDoc()],
      previous: new Map([['ASML.AS', stored('ASML.AS', 110)]]),
    })
    const result = await run()

    expect(result).toMatchObject({ evaluated: 1, fired: 0, mailed: false })
    expect(cms.events).toEqual([])
    expect(mailer.sent).toEqual([])
  })

  it('skips an alert whose symbol did not price this run', async () => {
    const { cms, run } = stage({ alerts: [alertDoc()], prices: new Map() })
    const result = await run()

    expect(result).toMatchObject({ evaluated: 0, fired: 0 })
    expect(cms.events).toEqual([])
  })

  it('does not stamp the cooldown when the event could not be written', async () => {
    const { cms, mailer, run } = stage({ alerts: [alertDoc()], failCreateAlertEvent: true })
    const result = await run()

    expect(result.fired).toBe(0)
    expect(cms.fired).toEqual([])
    expect(mailer.sent).toEqual([])
    expect(result.errors[0]).toContain('alert 1 event write')
  })

  it('keeps a crossing whose event could not be written, for the next run', async () => {
    const { run } = stage({ alerts: [alertDoc()], failCreateAlertEvent: true })

    expect((await run()).pending).toEqual([
      {
        owner: OWNER,
        alert: 1,
        firedAt: NOW.toISOString(),
        message: 'ASML.AS entered the buy zone at 110.00 EUR',
        price: 110,
        currency: 'EUR',
        link: '/research/1#alerts',
      },
    ])
  })

  it('records a kept crossing with its first time and mails it with its link', async () => {
    const { cms, mailer, run } = stage({
      alerts: [alertDoc()],
      previous: new Map([['ASML.AS', stored('ASML.AS', 110)]]),
      retries: [owed()],
    })
    const result = await run()

    expect(result).toMatchObject({ fired: 1, mailed: true, pending: [], errors: [] })
    expect(cms.events.map((event) => event.firedAt)).toEqual([EARLIER])
    expect(cms.fired).toEqual([{ id: 1, firedAt: EARLIER }])
    expect(mailer.sent[0]?.text).toContain(
      `  - ASML.AS entered the buy zone at 110.00 EUR (at ${EARLIER})\n` +
        '    https://portofoliu.app/research/1\n',
    )
  })

  it('does not write a second event for a kept crossing whose event already landed', async () => {
    const { cms, run } = stage({
      alerts: [alertDoc()],
      retries: [owed()],
      storedEvents: [
        {
          owner: OWNER,
          alert: 1,
          firedAt: EARLIER,
          message: 'ASML.AS entered the buy zone at 110.00 EUR',
          price: 110,
          currency: 'EUR',
        },
      ],
    })
    const result = await run()

    expect(cms.events).toHaveLength(1)
    expect(cms.fired).toEqual([{ id: 1, firedAt: EARLIER }])
    expect(result).toMatchObject({ fired: 1, pending: [] })
  })

  it('keeps the crossing again when the retry fails too', async () => {
    const { run } = stage({ alerts: [alertDoc()], retries: [owed()], failCreateAlertEvent: true })

    expect((await run()).pending).toEqual([owed()])
  })

  it('drops a kept crossing the CMS refuses, such as one whose alert was deleted', async () => {
    const { run } = stage({ alerts: [], retries: [owed()], refuseCreateAlertEvent: true })
    const result = await run()

    expect(result.pending).toEqual([])
    expect(result.errors[0]).toContain('alert 1 event write refused, crossing dropped')
  })

  it('mails nothing when the cooldown stamp failed, so a retry cannot storm the inbox', async () => {
    const { cms, mailer, run } = stage({ alerts: [alertDoc()], failMarkAlertFired: true })
    const result = await run()

    expect(result.fired).toBe(0)
    expect(cms.fired).toEqual([])
    expect(mailer.sent).toEqual([])
    expect(result.errors[0]).toContain('alert 1 cooldown stamp')
    expect(result.pending.map((firing) => firing.alert)).toEqual([1])
  })

  it('reports a delivery it cannot address rather than throwing', async () => {
    const { cms, run } = stage({ alerts: [alertDoc()], ownerEmail: null })
    const result = await run()

    expect(result.fired).toBe(1)
    expect(cms.events).toHaveLength(1)
    expect(result.errors[0]).toContain('no address')
  })

  it('reads a holding alert through the holding symbol', async () => {
    const { cms, run } = stage({
      alerts: [
        alertDoc({
          research: null,
          holding: 4,
          rule: 'crosses-below',
          threshold: 120,
          currency: 'EUR',
        }),
      ],
      holdings: [holdingDoc({ id: 4, symbol: 'ASML.AS' })],
    })

    await run()

    expect(cms.events[0]?.message).toBe('ASML.AS crossed below 120.00 at 110.00 EUR')
  })

  it('links a holding alert in the mail to the holding page, where it is managed', async () => {
    const { mailer, run } = stage({
      alerts: [
        alertDoc({
          research: null,
          holding: 4,
          rule: 'crosses-below',
          threshold: 120,
          currency: 'EUR',
        }),
      ],
      holdings: [holdingDoc({ id: 4, symbol: 'ASML.AS' })],
    })

    await run()

    expect(mailer.sent[0]?.text).toContain('    https://portofoliu.app/holdings/4/edit#alerts\n')
    expect(mailer.sent[0]?.text).not.toContain('/research/')
  })

  it('ignores a holding that carries no price feed', async () => {
    const { run } = stage({
      alerts: [
        alertDoc({
          research: null,
          holding: 4,
          rule: 'crosses-below',
          threshold: 120,
          currency: 'EUR',
        }),
      ],
      holdings: [holdingDoc({ id: 4, valuation: 'manual', symbol: null })],
    })

    expect((await run()).evaluated).toBe(0)
  })

  it('writes nothing for a crossing threshold quoted in another currency than the symbol', async () => {
    const { cms, run } = stage({
      alerts: [alertDoc({ rule: 'crosses-below', threshold: 120, currency: 'GBP' })],
    })
    const result = await run()

    expect(result).toMatchObject({ evaluated: 1, fired: 0 })
    expect(cms.events).toEqual([])
  })

  it('still fires a day-move alert that carries no currency, a percentage having none', async () => {
    const { cms, run } = stage({
      alerts: [alertDoc({ rule: 'day-move-exceeds-pct', threshold: 5 })],
      previous: new Map([['ASML.AS', stored('ASML.AS', 101)]]),
      closes: new Map([['ASML.AS', stored('ASML.AS', 100)]]),
    })
    const result = await run()

    expect(result).toMatchObject({ evaluated: 1, fired: 1 })
    expect(cms.events[0]?.message).toContain('+10.0%')
  })

  it('suppresses a pre-split day-move alert without suppressing another rule whose own cursor is post-split', async () => {
    const cms = fakeCms()
    const mailer = createFakeMailer()
    const env = { EMAIL: mailer.binding, MEMBER_MAIL_FROM: 'no-reply@portofoliu.app' } as Env
    const current: NetWorthPrice = {
      symbol: 'NVDA',
      price: 135,
      currency: 'USD',
      fetchedAt: '2026-08-03T15:00:00.000Z',
      checkedAt: '2026-08-03T15:00:00.000Z',
      source: 'yahoo',
    }
    const result = await evaluateAlerts(env, {
      cms: cms.client,
      owner: OWNER,
      ownerEmail: 'member@example.invalid',
      emailLanguage: 'en',
      alerts: [
        alertDoc({
          id: 1,
          research: 1,
          rule: 'crosses-above',
          threshold: 130,
          currency: 'USD',
        }),
        alertDoc({
          id: 2,
          research: 1,
          rule: 'day-move-exceeds-pct',
          threshold: 5,
        }),
      ],
      research: new Map([[1, researchDoc({ id: 1, quoteSymbol: 'NVDA' })]]),
      holdings: new Map(),
      prices: new Map([['NVDA', current]]),
      previous: new Map(),
      closes: new Map([
        [
          'NVDA',
          {
            id: 1,
            symbol: 'NVDA',
            price: 1200,
            currency: 'USD',
            source: 'yahoo',
            fetchedAt: '2026-08-02T20:00:00.000Z',
            checkedAt: '2026-08-02T20:00:00.000Z',
          },
        ],
      ]),
      cursors: new Map([
        [
          alertCursorKey(1),
          { symbol: 'NVDA', price: 120, currency: 'USD', fetchedAt: '2026-08-03T14:00:00.000Z' },
        ],
        [
          alertCursorKey(2),
          { symbol: 'NVDA', price: 120, currency: 'USD', fetchedAt: '2026-08-03T14:00:00.000Z' },
        ],
      ]),
      splits: new Map([['NVDA', '2026-08-03T13:30:00.000Z']]),
      retries: [],
      now: new Date('2026-08-03T15:00:00.000Z'),
    })

    expect(result.evaluated).toBe(1)
    expect(result.fired).toBe(1)
    expect(cms.events.map((event) => event.alert)).toEqual([1])
  })

  it('skips evaluation and does not fire when an observation is older than the tenant cursor', async () => {
    const cms = fakeCms()
    const mailer = createFakeMailer()
    const env = { EMAIL: mailer.binding, MEMBER_MAIL_FROM: 'no-reply@portofoliu.app' } as Env
    const olderQuote: NetWorthPrice = {
      symbol: 'ASML.AS',
      price: 110,
      currency: 'EUR',
      fetchedAt: '2026-08-05T11:00:00.000Z',
      checkedAt: '2026-08-05T12:00:00.000Z',
      source: 'cnbc',
    }
    const cursor = {
      symbol: 'ASML.AS',
      price: 130,
      currency: 'EUR' as const,
      fetchedAt: '2026-08-05T11:30:00.000Z',
    }
    const result = await evaluateAlerts(env, {
      cms: cms.client,
      owner: OWNER,
      ownerEmail: 'member@example.invalid',
      emailLanguage: 'en',
      alerts: [alertDoc({ id: 1, rule: 'crosses-below', threshold: 120, currency: 'EUR' })],
      research: new Map([[1, zonedNote()]]),
      holdings: new Map(),
      prices: new Map([['ASML.AS', olderQuote]]),
      previous: new Map(),
      closes: new Map(),
      cursors: new Map([[alertCursorKey(1), cursor]]),
      retries: [],
      now: NOW,
    })

    expect(result.evaluated).toBe(0)
    expect(result.fired).toBe(0)
    expect(cms.events).toEqual([])
    expect(result.cursors.get(alertCursorKey(1))).toEqual(cursor)
  })
})

describe('pruneAcknowledgedEvents', () => {
  it('deletes only the acknowledged events older than the retention window', async () => {
    const cms = fakeCms()
    const result = await pruneAcknowledgedEvents(cms.client, OWNER, NOW)

    expect(result).toEqual({ deleted: 1, errors: [] })
    expect(cms.pruned).toEqual([{ owner: OWNER, firedBefore: '2026-05-07T12:00:00.000Z' }])
    expect(ACKNOWLEDGED_EVENT_RETENTION_DAYS).toBe(90)
  })

  it('reports a prune it could not run rather than throwing at the tenant loop', async () => {
    const cms = fakeCms({ failPruneAlertEvents: true })
    const result = await pruneAcknowledgedEvents(cms.client, OWNER, NOW)

    expect(result.deleted).toBe(0)
    expect(result.errors[0]).toContain('alert event prune')
  })
})

describe('symbolsNeedingCloses', () => {
  it('asks for a previous close only for the rule that needs one', () => {
    const source = {
      research: new Map([[1, zonedNote()]]),
      holdings: new Map<number, HoldingDoc>(),
    }
    const alerts = [
      alertDoc({ id: 1 }),
      alertDoc({ id: 2, rule: 'day-move-exceeds-pct', threshold: 5 }),
    ]

    expect(symbolsNeedingCloses(alerts, source)).toEqual(['ASML.AS'])
    expect(symbolsNeedingCloses([alertDoc()], source)).toEqual([])
  })
})
