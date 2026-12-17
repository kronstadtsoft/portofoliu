import { currencyRequiredMessage } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import {
  alertBlockedBecause,
  duplicateOf,
  NO_ZONE_TO_WATCH,
  type WatchContext,
  zoneAlertLive,
} from '../app/lib/alert-health'
import type { AlertDoc } from '../app/lib/alerts'
import {
  savedNoticeFor,
  ZONE_CONFIRMED,
  ZONE_CONFIRMED_ALERT_LIVE,
} from '../app/lib/research-detail'

const WATCHED: WatchContext = {
  hasSymbol: true,
  quoteCurrency: 'EUR',
  quotePrice: null,
  hasZone: true,
  zoneCurrency: 'EUR',
}

function alert(over: Partial<AlertDoc>): AlertDoc {
  return {
    id: 1,
    rule: 'enters-buy-zone',
    threshold: null,
    currency: '',
    active: true,
    cooldownHours: 168,
    lastFiredAt: null,
    ...over,
  }
}

describe('alertBlockedBecause, for a buy-zone alert', () => {
  it('says nothing when the zone and the quote share a currency', () => {
    expect(alertBlockedBecause(alert({}), WATCHED)).toBeNull()
  })

  it('refuses to present a zone alert as healthy after the zone edges were deleted', () => {
    expect(alertBlockedBecause(alert({}), { ...WATCHED, hasZone: false, zoneCurrency: null })).toBe(
      NO_ZONE_TO_WATCH,
    )
  })

  it('names both currencies when the zone can never be compared with the quote', () => {
    expect(alertBlockedBecause(alert({}), { ...WATCHED, zoneCurrency: 'USD' })).toBe(
      'The zone is written in USD and the latest price is in EUR, so this alert cannot fire.',
    )
  })

  it('claims no mismatch while no quote has arrived to mismatch against', () => {
    expect(alertBlockedBecause(alert({}), { ...WATCHED, quoteCurrency: null })).toBeNull()
  })
})

describe('alertBlockedBecause, for a crossing alert', () => {
  const crossing = alert({ rule: 'crosses-above', threshold: 95, currency: 'USD' })

  it('discloses the currency the alert was created with against the quote it must meet', () => {
    expect(alertBlockedBecause(crossing, WATCHED)).toBe(
      'This alert is written in USD and the latest price is in EUR, so it cannot fire.',
    )
  })

  it('says nothing once the two agree', () => {
    expect(alertBlockedBecause(crossing, { ...WATCHED, quoteCurrency: 'USD' })).toBeNull()
  })

  it('leaves the percentage rule alone, since no currency applies to it', () => {
    const move = alert({ rule: 'day-move-exceeds-pct', threshold: 5 })
    expect(alertBlockedBecause(move, { ...WATCHED, quoteCurrency: 'USD' })).toBeNull()
  })
})

describe('zoneAlertLive', () => {
  it('is true only for an active zone alert that could actually fire', () => {
    expect(zoneAlertLive([alert({})], WATCHED)).toBe(true)
  })

  it('is false when the note carries no zone alert at all', () => {
    expect(zoneAlertLive([], WATCHED)).toBe(false)
    expect(zoneAlertLive([alert({ rule: 'crosses-above', threshold: 9 })], WATCHED)).toBe(false)
  })

  it('is false when the only zone alert is paused', () => {
    expect(zoneAlertLive([alert({ active: false })], WATCHED)).toBe(false)
  })

  it('is false when the note has no quote symbol, so nothing evaluates it', () => {
    expect(zoneAlertLive([alert({})], { ...WATCHED, hasSymbol: false })).toBe(false)
  })

  it('is false when the zone is in a currency the quote is not', () => {
    expect(zoneAlertLive([alert({})], { ...WATCHED, zoneCurrency: 'USD' })).toBe(false)
  })
})

describe('the confirm-the-zone notice', () => {
  const confirmed = new URLSearchParams('saved=confirmed')

  it('claims the alert is live only when one is', () => {
    expect(savedNoticeFor(confirmed, 'ASML', true)).toBe(ZONE_CONFIRMED_ALERT_LIVE)
  })

  it('confirms the zone without inventing an alert that does not exist', () => {
    expect(savedNoticeFor(confirmed, 'ASML', false)).toBe(ZONE_CONFIRMED)
    expect(ZONE_CONFIRMED).not.toContain('alert')
  })

  it('leaves the other notices alone', () => {
    expect(savedNoticeFor(new URLSearchParams('saved=added'), 'ASML', false)).toBe('Filed ASML.')
    expect(savedNoticeFor(new URLSearchParams(''), 'ASML', true)).toBeNull()
  })
})

describe('duplicateOf', () => {
  const existing = [
    alert({ id: 1 }),
    alert({ id: 2, rule: 'crosses-above', threshold: 150, currency: 'EUR' }),
  ]

  it('catches the second press of a form that kept its values', () => {
    expect(duplicateOf(existing, { rule: 'crosses-above', threshold: 150, currency: 'EUR' })).toBe(
      true,
    )
  })

  it('catches a second buy-zone alert, which carries no threshold or currency', () => {
    expect(duplicateOf(existing, { rule: 'enters-buy-zone', threshold: null, currency: '' })).toBe(
      true,
    )
  })

  it('lets a different threshold, currency or rule through', () => {
    expect(duplicateOf(existing, { rule: 'crosses-above', threshold: 151, currency: 'EUR' })).toBe(
      false,
    )
    expect(duplicateOf(existing, { rule: 'crosses-above', threshold: 150, currency: 'USD' })).toBe(
      false,
    )
    expect(duplicateOf(existing, { rule: 'crosses-below', threshold: 150, currency: 'EUR' })).toBe(
      false,
    )
  })

  it('has nothing to refuse on a note with no alerts', () => {
    expect(duplicateOf([], { rule: 'enters-buy-zone', threshold: null, currency: '' })).toBe(false)
  })
})

describe('currencyRequiredMessage', () => {
  it('repeats the ledger’s own refusal rather than inventing a second wording', () => {
    expect(currencyRequiredMessage('crosses-above')).toBe(
      'The "Crosses above a price" rule compares a price, so it needs the currency that price is quoted in.',
    )
  })
})

describe('alertBlockedBecause, for a crossing written on the far side of the price', () => {
  const priced = { ...WATCHED, quotePrice: 27.85 }
  const below = alert({ rule: 'crosses-below', threshold: 30, currency: 'EUR' })
  const above = alert({ rule: 'crosses-above', threshold: 25, currency: 'EUR' })

  it('says the price is already past the level, and what makes the alert fire', () => {
    expect(alertBlockedBecause(below, priced)).toMatch(/already below.*rises above it/)
    expect(alertBlockedBecause(above, priced)).toMatch(/already above.*falls below it/)
  })

  it('says nothing for a level still ahead, a paused alert or an unknown price', () => {
    expect(alertBlockedBecause({ ...below, threshold: 25 }, priced)).toBeNull()
    expect(alertBlockedBecause({ ...below, active: false }, priced)).toBeNull()
    expect(alertBlockedBecause(below, WATCHED)).toBeNull()
  })
})
