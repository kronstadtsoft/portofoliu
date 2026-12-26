import { describe, expect, it } from 'vitest'
import {
  alertSentence,
  cooldownPhrase,
  holdingWatchBlockedBecause,
  lastFiredPhrase,
  readAlerts,
  readInboxLines,
  timeAgo,
  totalOf,
  UNREADABLE_INBOX,
  watchBlockedBecause,
  wholeCooldownHours,
  zoneAlertBlockedBecause,
} from '../app/lib/alerts'
import { readAlertInbox } from '../app/lib/alerts.server'
import type { CmsReader } from '../app/lib/cms-read.server'

const NOW = new Date('2026-08-05T12:00:00.000Z')

describe('alertSentence', () => {
  it('reads the buy-zone rule, which carries no threshold, as a whole sentence', () => {
    expect(alertSentence({ rule: 'enters-buy-zone', threshold: null, currency: '' })).toBe(
      'Alerts when the price enters the buy zone.',
    )
  })

  it('ignores a threshold the buy-zone rule should never carry', () => {
    expect(alertSentence({ rule: 'enters-buy-zone', threshold: 95, currency: '' })).toBe(
      'Alerts when the price enters the buy zone.',
    )
  })

  it('names the price in the currency the alert itself stores, not the note’s', () => {
    expect(alertSentence({ rule: 'crosses-above', threshold: 95, currency: 'EUR' })).toBe(
      'Alerts when the price crosses above 95.00 EUR.',
    )
    expect(alertSentence({ rule: 'crosses-below', threshold: 80.5, currency: 'USD' })).toBe(
      'Alerts when the price crosses below 80.50 USD.',
    )
  })

  it('shows a sub-cent threshold as written instead of rounding it to 0.00', () => {
    expect(alertSentence({ rule: 'crosses-above', threshold: 0.001, currency: 'USD' })).toBe(
      'Alerts when the price crosses above 0.001 USD.',
    )
    expect(alertSentence({ rule: 'crosses-below', threshold: 27.855, currency: 'RON' })).toBe(
      'Alerts when the price crosses below 27.855 RON.',
    )
  })

  it('leaves the currency out when the alert carries none', () => {
    expect(alertSentence({ rule: 'crosses-above', threshold: 95, currency: '' })).toBe(
      'Alerts when the price crosses above 95.00.',
    )
  })

  it('reads the day-move rule as a percentage, unsigned and currency-free', () => {
    expect(alertSentence({ rule: 'day-move-exceeds-pct', threshold: 5, currency: '' })).toBe(
      'Alerts when the price moves more than 5.0% from the previous close.',
    )
    expect(alertSentence({ rule: 'day-move-exceeds-pct', threshold: -7.5, currency: '' })).toBe(
      'Alerts when the price moves more than 7.5% from the previous close.',
    )
  })

  it('says a threshold rule with no number never fires', () => {
    expect(alertSentence({ rule: 'crosses-above', threshold: null, currency: 'EUR' })).toBe(
      'Alerts when the price crosses above a price — no number is written, so it never fires.',
    )
    expect(alertSentence({ rule: 'day-move-exceeds-pct', threshold: null, currency: '' })).toBe(
      'Alerts when the price moves more than a % from the previous close — no number is written, so it never fires.',
    )
  })
})

describe('cooldownPhrase', () => {
  it('speaks the default week rather than 168 hours', () => {
    expect(cooldownPhrase(168)).toBe('at most once a week')
  })

  it('counts whole weeks past the first', () => {
    expect(cooldownPhrase(336)).toBe('at most once every 2 weeks')
  })

  it('speaks a day and then whole days', () => {
    expect(cooldownPhrase(24)).toBe('at most once a day')
    expect(cooldownPhrase(48)).toBe('at most once every 2 days')
    expect(cooldownPhrase(72)).toBe('at most once every 3 days')
  })

  it('speaks an hour and then whole hours', () => {
    expect(cooldownPhrase(1)).toBe('at most once an hour')
    expect(cooldownPhrase(2)).toBe('at most once every 2 hours')
    expect(cooldownPhrase(36)).toBe('at most once every 36 hours')
  })

  it('never speaks of less than an hour, whatever it is handed', () => {
    expect(cooldownPhrase(0)).toBe('at most once an hour')
    expect(cooldownPhrase(-5)).toBe('at most once an hour')
  })
})

describe('timeAgo', () => {
  it('counts minutes, hours and days, singular and plural', () => {
    expect(timeAgo('2026-08-05T11:59:30.000Z', NOW)).toBe('just now')
    expect(timeAgo('2026-08-05T11:59:00.000Z', NOW)).toBe('1 minute ago')
    expect(timeAgo('2026-08-05T11:58:00.000Z', NOW)).toBe('2 minutes ago')
    expect(timeAgo('2026-08-05T11:00:00.000Z', NOW)).toBe('1 hour ago')
    expect(timeAgo('2026-08-05T09:00:00.000Z', NOW)).toBe('3 hours ago')
    expect(timeAgo('2026-08-04T12:00:00.000Z', NOW)).toBe('1 day ago')
    expect(timeAgo('2026-08-02T12:00:00.000Z', NOW)).toBe('3 days ago')
  })

  it('has nothing to say about a missing or unreadable stamp', () => {
    expect(timeAgo(null, NOW)).toBeNull()
    expect(timeAgo('not a date', NOW)).toBeNull()
  })

  it('reads an alert that has never fired as such', () => {
    expect(lastFiredPhrase(null, NOW)).toBe('has not fired yet')
    expect(lastFiredPhrase('2026-08-02T12:00:00.000Z', NOW)).toBe('last fired 3 days ago')
  })
})

describe('readAlerts', () => {
  it('reads the rows it can and drops the ones it cannot', () => {
    const rows = readAlerts({
      docs: [
        {
          id: 3,
          rule: 'crosses-above',
          threshold: 95,
          currency: 'GBP',
          active: true,
          cooldownHours: 168,
          lastFiredAt: '2026-08-02T12:00:00.000Z',
        },
        { id: 4, rule: 'not-a-rule' },
        { rule: 'enters-buy-zone' },
      ],
    })

    expect(rows).toEqual([
      {
        id: 3,
        rule: 'crosses-above',
        threshold: 95,
        currency: 'GBP',
        active: true,
        cooldownHours: 168,
        lastFiredAt: '2026-08-02T12:00:00.000Z',
      },
    ])
  })

  it('leaves a rule that stores no currency reading as none', () => {
    const rows = readAlerts({ docs: [{ id: 5, rule: 'day-move-exceeds-pct', threshold: 5 }] })

    expect(rows[0]?.currency).toBe('')
  })
})

describe('the alert inbox', () => {
  it('keeps the stored message verbatim and dates the row', () => {
    const rows = readInboxLines(
      {
        docs: [
          {
            id: 9,
            message: 'ASML.AS entered the buy zone at 620.00 EUR',
            price: 620,
            currency: 'EUR',
            firedAt: '2026-08-05T09:00:00.000Z',
          },
          { id: 10, price: 12 },
        ],
      },
      NOW,
    )

    expect(rows).toEqual([
      {
        id: 9,
        message: 'ASML.AS entered the buy zone at 620.00 EUR',
        price: 620,
        currency: 'EUR',
        firedAt: '2026-08-05T09:00:00.000Z',
        ago: '3 hours ago',
        manageAt: null,
      },
    ])
  })

  it('links each line to the page that manages its alert, or to nothing once it is gone', () => {
    const line = (alert: unknown) => ({
      id: 1,
      message: 'ASML.AS crossed below 120.00 at 110.00 EUR',
      firedAt: '2026-08-05T09:00:00.000Z',
      alert,
    })
    const rows = readInboxLines(
      {
        docs: [
          line({ id: 3, research: 12, holding: null }),
          line({ id: 4, research: null, holding: { id: 7 } }),
          line(null),
          line(5),
        ],
      },
      NOW,
    )

    expect(rows.map((row) => row.manageAt)).toEqual([
      '/research/12#alerts',
      '/holdings/7/edit#alerts',
      null,
      null,
    ])
  })

  it('counts the rows it did not show', () => {
    expect(totalOf({ totalDocs: 12 }, 5)).toBe(12)
    expect(totalOf({}, 5)).toBe(5)
  })
})

describe('readAlertInbox', () => {
  const reader = (read: () => Promise<unknown>): CmsReader => ({
    fetch: () => Promise.resolve(new Response('{}')),
    read,
    readMaybe: read,
  })

  const now = new Date('2026-08-05T12:00:00.000Z')

  it('reports the inbox as unreadable rather than taking the dashboard down with it', async () => {
    const inbox = await readAlertInbox(
      reader(() => Promise.reject(new Error('the ledger answered 404'))),
      now,
    )
    expect(inbox).toEqual(UNREADABLE_INBOX)
  })

  it('reads an inbox that answers, and marks it available', async () => {
    const inbox = await readAlertInbox(
      reader(() =>
        Promise.resolve({
          totalDocs: 1,
          docs: [
            {
              id: 4,
              message: 'ASML.AS entered the buy zone at 512.00 EUR',
              firedAt: '2026-08-05T09:00:00.000Z',
              price: 512,
              currency: 'EUR',
            },
          ],
        }),
      ),
      now,
    )
    expect(inbox.unavailable).toBe(false)
    expect(inbox.rows).toHaveLength(1)
  })
})

describe('watchBlockedBecause', () => {
  it('speaks for the whole section, so the missing symbol is said once and not per form', () => {
    expect(watchBlockedBecause(false)).toContain('no symbol')
  })

  it('blocks nothing as soon as there is a symbol to price', () => {
    expect(watchBlockedBecause(true)).toBeNull()
  })
})

describe('zoneAlertBlockedBecause', () => {
  it('lets the one-click alert through when there is a zone to watch', () => {
    expect(zoneAlertBlockedBecause(true)).toBeNull()
  })

  it('asks for a zone when there is nothing to compare a price with', () => {
    expect(zoneAlertBlockedBecause(false)).toContain('Write a buy zone first')
  })
})

describe('wholeCooldownHours', () => {
  it('stores the same whole hours the row claims, so 1.5 is never enforced as 90 minutes', () => {
    expect(wholeCooldownHours(1.5)).toBe(2)
    expect(cooldownPhrase(1.5)).toBe('at most once every 2 hours')
    expect(wholeCooldownHours(0.2)).toBe(1)
    expect(wholeCooldownHours(168)).toBe(168)
  })
})

describe('holdingWatchBlockedBecause', () => {
  it('refuses a delisted holding before the form is filled in', () => {
    const delisted = { valuation: 'price-feed', symbol: 'ASML.AS', lifecycle: 'delisted' }
    expect(holdingWatchBlockedBecause(delisted)).toContain('marked delisted')
  })

  it('lets a priced, open holding carry alerts', () => {
    expect(
      holdingWatchBlockedBecause({ valuation: 'price-feed', symbol: 'ASML.AS', closedAt: null }),
    ).toBeNull()
  })

  it('says a hand-valued holding has no price to watch', () => {
    expect(holdingWatchBlockedBecause({ valuation: 'manual', symbol: null, closedAt: null })).toBe(
      'This holding has no price feed, so there is no price to watch it against.',
    )
  })

  it('says a price-feed holding without a symbol has no price to watch', () => {
    expect(holdingWatchBlockedBecause({ valuation: 'price-feed', symbol: '  ' })).toBe(
      'This holding has no price feed, so there is no price to watch it against.',
    )
  })

  it('says the alerts of a closed position no longer run', () => {
    expect(
      holdingWatchBlockedBecause({
        valuation: 'price-feed',
        symbol: 'ASML.AS',
        closedAt: '2026-08-01T00:00:00.000Z',
      }),
    ).toBe(
      'This holding is closed, so its alerts no longer run. Reopen it to watch the price again.',
    )
  })
})
