import { computeNetWorth } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import type { CmsClient } from '../src/cms'
import type { HoldingDoc } from '../src/cmsTypes'
import { reportDrift } from '../src/drift'
import { toNetWorthHolding } from '../src/mapping'
import { holdingDoc, settingsDoc } from './fakes/cms'

const NOW = new Date('2027-01-10T12:00:00.000Z')

const settings = settingsDoc({ owner: 7, targets: { equities: 60, cash: 40 }, driftPoints: 5 })

interface Owned {
  readonly kind: HoldingDoc['kind']
  readonly amount: number | null
  readonly over?: Partial<HoldingDoc>
}

const scene = (owned: readonly Owned[], splits: ReadonlyMap<string, string> = new Map()) => {
  const holdings = owned.map(({ kind, amount, over }, index) =>
    holdingDoc({
      id: index + 1,
      kind,
      valuation: 'manual',
      symbol: null,
      quantity: 1,
      manualValue: amount === null ? null : { amount, currency: 'EUR', asOf: NOW.toISOString() },
      ...over,
    }),
  )
  const breakdown = computeNetWorth({
    baseCurrency: 'EUR',
    holdings: holdings.map(toNetWorthHolding),
    prices: [
      {
        symbol: 'SPLIT',
        price: 60,
        currency: 'EUR',
        fetchedAt: NOW.toISOString(),
        checkedAt: NOW.toISOString(),
        source: null,
      },
    ],
    fxRates: [],
    thresholds: settings,
    asOf: NOW,
  })
  return { holdings, breakdown, splits }
}

const worth = (fund: number, cash: number, ...more: readonly Owned[]) =>
  scene([{ kind: 'fund', amount: fund }, { kind: 'cash', amount: cash }, ...more])

const inbox = (already: readonly string[] = []) => {
  const messages = [...already]
  const asked: string[] = []
  const cms = {
    listUnlinkedMessages: (_owner: number, since: string) => {
      asked.push(since)
      return Promise.resolve([...messages])
    },
    createAlertEvent: ({ message }: { message: string }) => {
      messages.push(message)
      return Promise.resolve()
    },
  } as unknown as CmsClient
  return { cms, messages, asked }
}

const mailbox = (fails = false) => {
  const sent: { readonly to: string; readonly subject: string; readonly text: string }[] = []
  const env = {
    MEMBER_MAIL_FROM: 'no-reply@example.test',
    EMAIL: {
      send: (mail: (typeof sent)[number]) => {
        sent.push(mail)
        return fails ? Promise.reject(new Error('refused')) : Promise.resolve()
      },
    },
  } as unknown as Env
  return { env, sent }
}

describe('reportDrift', () => {
  it('says once what is too far from its target, until the repeat is due', async () => {
    const { cms, messages, asked } = inbox(['Moved by hand'])
    const errors: string[] = []
    await reportDrift(mailbox().env, cms, settings, worth(700, 300), NOW, errors)
    await reportDrift(mailbox().env, cms, settings, worth(720, 280), NOW, errors)
    expect(messages.slice(1)).toEqual([
      'Stocks and funds: 10.0 points above the target of 60%',
      'Cash: 10.0 points below the target of 40%',
    ])
    expect(asked[0]).toBe('2026-12-11T12:00:00.000Z')
    await reportDrift(mailbox().env, cms, settings, worth(500, 500), NOW, errors)
    expect(messages).toHaveLength(5)
    expect(errors).toEqual([])
  })

  const feed = { valuation: 'price-feed', symbol: 'SPLIT', quantity: 1 } as const

  it.each([
    ['near its target', settings, worth(620, 380)],
    ['no limit', { ...settings, driftPoints: null }, worth(900, 100)],
    ['no targets', { ...settings, targets: null }, worth(900, 100)],
    ['a house without a value', settings, worth(900, 100, { kind: 'real-estate', amount: null })],
    [
      'a share without a price',
      settings,
      worth(900, 100, { kind: 'stock', amount: null, over: { ...feed, symbol: 'NEW' } }),
    ],
    [
      'a split that the member has not answered',
      settings,
      scene(
        [
          { kind: 'stock', amount: null, over: { ...feed, createdAt: '2026-01-01T00:00:00.000Z' } },
          { kind: 'cash', amount: 400 },
        ],
        new Map([['SPLIT', '2027-01-08T00:00:00.000Z']]),
      ),
    ],
  ])('asks the CMS nothing with %s', async (_why, with_, drifting) => {
    const { cms, asked } = inbox()
    await reportDrift(mailbox().env, cms, with_, drifting, NOW, [])
    expect(asked).toEqual([])
  })

  it.each([
    ['a debt without a value', { kind: 'liability', amount: null }],
    [
      'a delisted share',
      { kind: 'stock', amount: null, over: { ...feed, symbol: 'GONE', lifecycle: 'delisted' } },
    ],
  ] as const)('goes on with %s', async (_why, owned) => {
    const { cms, messages } = inbox()
    await reportDrift(mailbox().env, cms, settings, worth(900, 100, owned), NOW, [])
    expect(messages).toHaveLength(2)
  })

  it('reports a CMS that does not answer, and goes on', async () => {
    const cms = {
      listUnlinkedMessages: () => Promise.reject(new Error('down')),
    } as unknown as CmsClient
    const errors: string[] = []
    await reportDrift(mailbox().env, cms, settings, worth(900, 100), NOW, errors)
    expect(errors).toEqual(['drift alert: down'])
  })

  const mailed = { ...settings, ownerEmail: 'member@example.test', driftEmail: true }

  it('sends what is new by email when the member asked for it, in their language', async () => {
    const { env, sent } = mailbox()
    const { cms } = inbox(['Cash: 9.0 points below the target of 40%'])
    await reportDrift(env, cms, { ...mailed, emailLanguage: 'ro' }, worth(700, 300), NOW, [])
    await reportDrift(env, cms, { ...mailed, emailLanguage: 'ro' }, worth(700, 300), NOW, [])
    expect(sent).toHaveLength(1)
    expect(sent[0]?.to).toBe('member@example.test')
    expect(sent[0]?.text).toContain('Acțiuni și fonduri: cu 10,0 puncte peste ținta de 60%')
    expect(sent[0]?.text).not.toContain('Numerar')
    expect(sent[0]?.text).toContain('/targets')
  })

  it('sends no email to a member who did not ask for one', async () => {
    const { env, sent } = mailbox()
    await reportDrift(env, inbox().cms, { ...mailed, driftEmail: false }, worth(700, 300), NOW, [])
    expect(sent).toEqual([])
  })

  it('keeps the message in the inbox when the email is refused', async () => {
    const { cms, messages } = inbox()
    const errors: string[] = []
    await reportDrift(mailbox(true).env, cms, mailed, worth(700, 300), NOW, errors)
    expect(messages).toHaveLength(2)
    expect(errors).toEqual(['drift mail: refused'])
  })
})
