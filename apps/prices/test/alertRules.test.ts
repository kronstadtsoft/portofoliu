import { describe, expect, it } from 'vitest'
import { type AlertInput, evaluateAlert, type Reading } from '../src/alertRules'
import type { BuyZone } from '../src/cmsTypes'

const NOW = new Date('2026-08-05T12:00:00.000Z')

const HOUR_MS = 3_600_000

const zone = (over: Partial<BuyZone> = {}): BuyZone => ({
  low: 100,
  high: 120,
  currency: 'EUR',
  stale: false,
  ...over,
})

const alert = (over: Partial<AlertInput> = {}): AlertInput => ({
  rule: 'enters-buy-zone',
  threshold: null,
  currency: null,
  lastFiredAt: null,
  cooldownHours: 168,
  ...over,
})

const reading = (over: Partial<Reading> = {}): Reading => ({
  symbol: 'ASML.AS',
  price: 110,
  currency: 'EUR',
  previous: { price: 130, currency: 'EUR' },
  close: null,
  zone: zone(),
  ...over,
})

describe('enters-buy-zone', () => {
  it('fires when the price crosses in from outside', () => {
    expect(evaluateAlert(alert(), reading(), NOW)).toEqual({
      message: 'ASML.AS entered the buy zone at 110.00 EUR',
      price: 110,
      currency: 'EUR',
    })
  })

  it('does not fire again while the price simply stays inside', () => {
    const inside = reading({ previous: { price: 115, currency: 'EUR' } })

    expect(evaluateAlert(alert(), inside, NOW)).toBeNull()
  })

  it('does not fire when the price is still outside', () => {
    expect(evaluateAlert(alert(), reading({ price: 130 }), NOW)).toBeNull()
  })

  it('never fires on a stale zone, however cleanly the price crosses in', () => {
    expect(evaluateAlert(alert(), reading({ zone: zone({ stale: true }) }), NOW)).toBeNull()
  })

  it('refuses to compare a zone with a quote in another currency', () => {
    expect(evaluateAlert(alert(), reading({ zone: zone({ currency: 'USD' }) }), NOW)).toBeNull()
  })

  it('refuses to compare against a previous quote in another currency', () => {
    const mixed = reading({ previous: { price: 130, currency: 'USD' } })

    expect(evaluateAlert(alert(), mixed, NOW)).toBeNull()
  })

  it('has nothing to compare with on the very first quote', () => {
    expect(evaluateAlert(alert(), reading({ previous: null }), NOW)).toBeNull()
  })

  it('treats a one-sided zone as a half-open range', () => {
    const open = reading({ price: 90, zone: zone({ low: null, high: 100 }) })

    expect(evaluateAlert(alert(), open, NOW)).not.toBeNull()
  })

  it('does nothing for a note that carries no zone', () => {
    expect(evaluateAlert(alert(), reading({ zone: null }), NOW)).toBeNull()
  })
})

describe('cooldown', () => {
  it('stays quiet inside the window', () => {
    const cooling = alert({
      lastFiredAt: new Date(NOW.getTime() - 2 * HOUR_MS).toISOString(),
      cooldownHours: 3,
    })

    expect(evaluateAlert(cooling, reading(), NOW)).toBeNull()
  })

  it('speaks again once the window has passed', () => {
    const rested = alert({
      lastFiredAt: new Date(NOW.getTime() - 4 * HOUR_MS).toISOString(),
      cooldownHours: 3,
    })

    expect(evaluateAlert(rested, reading(), NOW)).not.toBeNull()
  })

  it('treats the exact boundary as rested', () => {
    const boundary = alert({
      lastFiredAt: new Date(NOW.getTime() - 3 * HOUR_MS).toISOString(),
      cooldownHours: 3,
    })

    expect(evaluateAlert(boundary, reading(), NOW)).not.toBeNull()
  })

  it('stays quiet on a stamp it cannot read, a cooldown failing closed', () => {
    const unreadable = alert({ lastFiredAt: 'not a date', cooldownHours: 3 })

    expect(evaluateAlert(unreadable, reading(), NOW)).toBeNull()
  })
})

describe('crosses-above and crosses-below', () => {
  const above = alert({ rule: 'crosses-above', threshold: 120, currency: 'EUR' })
  const below = alert({ rule: 'crosses-below', threshold: 100, currency: 'EUR' })

  it('fires when the price arrives from under the line', () => {
    const crossing = reading({ price: 125, previous: { price: 118, currency: 'EUR' } })

    expect(evaluateAlert(above, crossing, NOW)?.message).toBe(
      'ASML.AS crossed above 120.00 at 125.00 EUR',
    )
  })

  it('does not fire when the price was already above', () => {
    const settled = reading({ price: 125, previous: { price: 124, currency: 'EUR' } })

    expect(evaluateAlert(above, settled, NOW)).toBeNull()
  })

  it('fires downward on the mirror condition', () => {
    const crossing = reading({ price: 95, previous: { price: 101, currency: 'EUR' } })

    expect(evaluateAlert(below, crossing, NOW)?.message).toBe(
      'ASML.AS crossed below 100.00 at 95.00 EUR',
    )
  })

  it('does not fire when the price was already below', () => {
    const settled = reading({ price: 95, previous: { price: 96, currency: 'EUR' } })

    expect(evaluateAlert(below, settled, NOW)).toBeNull()
  })

  it('counts a price sitting exactly on the line as still on the near side', () => {
    const crossing = reading({ price: 121, previous: { price: 120, currency: 'EUR' } })

    expect(evaluateAlert(above, crossing, NOW)).not.toBeNull()
  })

  it('does nothing without a threshold', () => {
    expect(
      evaluateAlert(alert({ rule: 'crosses-above', currency: 'EUR' }), reading(), NOW),
    ).toBeNull()
  })

  it('fires when the threshold is quoted in the same currency as the price', () => {
    const crossing = reading({ price: 125, previous: { price: 118, currency: 'EUR' } })

    expect(evaluateAlert(above, crossing, NOW)).not.toBeNull()
  })

  it('refuses to compare a threshold quoted in another currency', () => {
    const mismatched = alert({ rule: 'crosses-above', threshold: 120, currency: 'GBP' })
    const crossing = reading({ price: 125, previous: { price: 118, currency: 'EUR' } })

    expect(evaluateAlert(mismatched, crossing, NOW)).toBeNull()
  })

  it('refuses a threshold carrying no currency at all, which names no price', () => {
    const bare = alert({ rule: 'crosses-below', threshold: 100 })
    const crossing = reading({ price: 95, previous: { price: 101, currency: 'EUR' } })

    expect(evaluateAlert(bare, crossing, NOW)).toBeNull()
  })
})

describe('day-move-exceeds-pct', () => {
  const mover = alert({ rule: 'day-move-exceeds-pct', threshold: 5 })

  const sinceClose = (price: number, was: number): Reading =>
    reading({
      price,
      previous: { price: was, currency: 'EUR' },
      close: { price: 100, currency: 'EUR' },
    })

  it('measures against the previous close, not the previous quote', () => {
    expect(evaluateAlert(mover, sinceClose(90, 99), NOW)?.message).toBe(
      'ASML.AS moved -10.0% from the previous close, at 90.00 EUR',
    )
  })

  it('fires on a rise as well as a fall', () => {
    expect(evaluateAlert(mover, sinceClose(110, 101), NOW)?.message).toContain('+10.0%')
  })

  it('stays quiet inside the band', () => {
    expect(evaluateAlert(mover, sinceClose(102, 100), NOW)).toBeNull()
  })

  it('does not fire again once the move is already past the band', () => {
    expect(evaluateAlert(mover, sinceClose(89, 90), NOW)).toBeNull()
  })

  it('does not fire again on a stock that gapped down and simply sat there', () => {
    expect(evaluateAlert(mover, sinceClose(88, 88), NOW)).toBeNull()
  })

  it('stays quiet swinging edge to edge, the day already having been a big one', () => {
    expect(evaluateAlert(mover, sinceClose(110, 90), NOW)).toBeNull()
  })

  it('has nothing to measure without a close', () => {
    expect(evaluateAlert(mover, reading({ close: null }), NOW)).toBeNull()
  })

  it('has nothing to compare with on the very first quote', () => {
    const moved = reading({ price: 90, previous: null, close: { price: 100, currency: 'EUR' } })

    expect(evaluateAlert(mover, moved, NOW)).toBeNull()
  })

  it('refuses a close quoted in another currency', () => {
    const mixed = reading({
      price: 90,
      previous: { price: 99, currency: 'EUR' },
      close: { price: 100, currency: 'USD' },
    })

    expect(evaluateAlert(mover, mixed, NOW)).toBeNull()
  })

  it('refuses to read a previous quote in another currency', () => {
    const mixed = reading({
      price: 90,
      previous: { price: 99, currency: 'USD' },
      close: { price: 100, currency: 'EUR' },
    })

    expect(evaluateAlert(mover, mixed, NOW)).toBeNull()
  })

  it('fires with no currency on the alert, because a percentage is currency-independent', () => {
    expect(mover.currency).toBeNull()
    expect(evaluateAlert(mover, sinceClose(110, 101), NOW)).not.toBeNull()
  })
})
