import { computeNetWorth } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import type { CmsClient } from '../src/cms'
import type { HoldingDoc, UserSettingsDoc } from '../src/cmsTypes'
import { toNetWorthHolding } from '../src/mapping'
import { forgetSummaries, type SentSummaries, sendSummary } from '../src/summaryMail'
import { holdingDoc, settingsDoc } from './fakes/cms'

const MONDAY = new Date('2027-01-11T06:04:00.000Z')

const asked = settingsDoc({
  ownerEmail: 'member@example.test',
  summaryEmail: 'weekly',
})

const holdings = [
  holdingDoc({ id: 1, name: 'Acme\nCorp', symbol: 'ACME', quantity: 10 }),
  holdingDoc({
    id: 2,
    name: 'Savings',
    kind: 'cash',
    valuation: 'manual',
    symbol: null,
    manualValue: { amount: 500, currency: 'EUR', asOf: MONDAY.toISOString() },
  }),
]

const valuedAt = (price: number, rows: readonly HoldingDoc[] = holdings) =>
  computeNetWorth({
    baseCurrency: 'EUR',
    holdings: rows.map(toNetWorthHolding),
    prices: [
      {
        symbol: 'ACME',
        price,
        currency: 'EUR',
        fetchedAt: MONDAY.toISOString(),
        checkedAt: MONDAY.toISOString(),
        source: null,
      },
    ],
    fxRates: [],
    thresholds: asked,
    asOf: MONDAY,
  })

const sentBefore = (day?: string, over: Partial<SentSummaries> = {}): SentSummaries => ({
  entries: new Map(day === undefined ? [] : [[asked.owner, day]]),
  unreadableOwners: new Set(),
  listFailed: false,
  ...over,
})

const KEPT = 'state/summaries/1.json {"day":"2027-01-11"}'

const scene = ({ stored = true, refuses = false, down = false } = {}) => {
  const sent: { readonly to: string; readonly subject: string; readonly text: string }[] = []
  const marks: string[] = []
  const paths: string[] = []
  const errors: string[] = []
  const env = {
    MEMBER_MAIL_FROM: 'no-reply@example.test',
    OPS: {
      put: (key: string, body: string) => {
        marks.push(`${key} ${body}`)
        return Promise.resolve()
      },
      delete: (key: string) => {
        marks.push(`${key} gone`)
        return Promise.resolve()
      },
    },
    EMAIL: {
      send: (mail: (typeof sent)[number]) => {
        if (refuses) {
          return Promise.reject(new Error('refused'))
        }
        sent.push(mail)
        return Promise.resolve()
      },
    },
  } as unknown as Env
  const cms = {
    readOwned: (_owner: number, path: string) => {
      paths.push(path)
      if (down) {
        return Promise.reject(new Error('down'))
      }
      if (path.startsWith('/api/events')) {
        return Promise.resolve({ docs: [{ date: '2027-01-14T00:00:00.000Z', title: 'Results' }] })
      }
      const until = new URL(path, 'https://cms.test').searchParams.get(
        'where[date][less_than_equal]',
      )
      const day = String(until).slice(0, 10)
      const breakdown = valuedAt(day === '2027-01-31' ? 90 : 100)
      return Promise.resolve({ docs: stored ? [{ date: `${day}T00:00:00.000Z`, breakdown }] : [] })
    },
  } as unknown as CmsClient
  const send = (settings: UserSettingsDoc, now = MONDAY, before = sentBefore('2027-01-04')) =>
    sendSummary(
      env,
      cms,
      settings,
      { holdings, breakdown: valuedAt(120), prices: new Map() },
      before,
      now,
      errors,
    )
  return { sent, marks, paths, errors, send }
}

/** The number formats put hard spaces between an amount and its currency. */
const textOf = (sent: readonly { readonly text: string }[]): string =>
  sent.map(({ text }) => text.replaceAll('\u00a0', ' ')).join()

describe('sendSummary', () => {
  it('says what changed and why, and what comes next', async () => {
    const { send, sent, marks, errors } = scene()
    expect(await send(asked)).toBe(true)
    expect(errors).toEqual([])
    expect(marks).toEqual([KEPT])
    expect(sent[0]?.subject).toBe('Portofoliu: your week')
    expect(textOf(sent)).toBe(
      [
        'From 4 January 2027 to 11 January 2027.',
        '',
        'Net worth: EUR 1,700.00',
        'Change: +EUR 200.00 (+13.3%)',
        '  - Prices and exchange rates: +EUR 200.00',
        '',
        'Rose the most:',
        '  - Acme Corp: +EUR 200.00 (+20.0%)',
        '',
        'In your calendar for the next 7 days:',
        '  - 14 January 2027: Results',
        '',
        'The whole summary: https://portofoliu.app/summary',
        '',
        'You asked for this email in Settings, and can turn it off there: https://portofoliu.app/settings',
        '',
      ].join('\n'),
    )
  })

  it('writes the month before in Romanian, without a calendar', async () => {
    const { send, sent, paths } = scene()
    await send(
      { ...asked, summaryEmail: 'monthly', emailLanguage: 'ro' },
      new Date('2027-02-01T07:00:00.000Z'),
    )
    const text = textOf(sent)
    expect(text).toContain('De la 31 decembrie 2026 la 31 ianuarie 2027.')
    expect(text).toContain('Au scăzut cel mai mult:\n  - Acme Corp: -100,00 EUR (-10,0%)')
    expect(text).toContain('/summary?period=last-month')
    expect(paths.some((path) => path.startsWith('/api/events'))).toBe(false)
  })

  it.each<[string, Partial<UserSettingsDoc>]>([
    ['did not ask', { summaryEmail: null }],
    ['has no address', { ownerEmail: null }],
    ['asked for the month', { summaryEmail: 'monthly' }],
  ])('reads nothing for a member who %s', async (_why, over) => {
    const { send, paths, sent } = scene()
    expect(await send({ ...asked, ...over })).toBe(false)
    expect([...paths, ...sent]).toEqual([])
  })

  it.each([
    ['it went out already', sentBefore('2027-01-11')],
    ['the days cannot be listed', sentBefore(undefined, { listFailed: true })],
    ['the day cannot be read', sentBefore(undefined, { unreadableOwners: new Set([asked.owner]) })],
  ])('reads nothing when %s', async (_why, before) => {
    const { send, paths, sent } = scene()
    expect(await send(asked, MONDAY, before)).toBe(false)
    expect([...paths, ...sent]).toEqual([])
  })

  it('forgets the day when the first email of a member is refused', async () => {
    const { send, marks } = scene({ refuses: true })
    await send(asked, MONDAY, sentBefore())
    expect(marks).toEqual([KEPT, 'state/summaries/1.json gone'])
  })

  it('keeps the day and sends nothing without a stored day to compare with', async () => {
    const { send, sent, marks } = scene({ stored: false })
    await send(asked)
    expect(sent).toEqual([])
    expect(marks).toEqual([KEPT])
  })

  it('gives the day back when the email is refused, so that the next run tries again', async () => {
    const { send, marks, errors } = scene({ refuses: true })
    await send(asked)
    expect(marks).toEqual([KEPT, 'state/summaries/1.json {"day":"2027-01-04"}'])
    expect(errors).toEqual(['summary mail: refused'])
  })

  it('leaves the day alone when the ledger cannot be read', async () => {
    const { send, marks, errors } = scene({ down: true })
    await send(asked)
    expect(marks).toEqual([])
    expect(errors).toEqual(['summary mail: down'])
  })
})

describe('forgetSummaries', () => {
  it('drops the day of a member who left or stopped, and no other', async () => {
    const gone: unknown[] = []
    const bucket = {
      delete: (keys: unknown) => {
        gone.push(keys)
        return Promise.resolve()
      },
    } as unknown as R2Bucket
    const days = new Map([1, 2, 3].map((owner) => [owner, '2027-01-11']))
    await forgetSummaries(
      bucket,
      sentBefore(undefined, { entries: days }),
      [{ settings: asked }, { settings: { ...asked, owner: 2, summaryEmail: null } }],
      [],
    )
    expect(gone).toEqual([['state/summaries/2.json', 'state/summaries/3.json']])
  })
})
