import { expect, test } from 'bun:test'
import { en, ro } from '@/i18n/messages'
import { alertHistory, alertScreen, alertSentence, firedText, newAlert } from './alerts'
import type { AlertBoard, AlertRow } from './types'

const ROW: AlertRow = {
  id: 1,
  rule: 'crosses-below',
  threshold: 0.000_12,
  currency: 'EUR',
  cooldownHours: 168,
  lastFiredAt: null,
  paused: false,
  obstacle: null,
}

const BOARD: AlertBoard = {
  rows: [ROW],
  hasZone: true,
  unwatched: null,
  currency: 'EUR',
  price: 1,
}

test('a sentence keeps every digit of a small price, in the language of the phone', () => {
  expect(alertSentence(ROW, en, 'en')).toBe('Falls below 0.00012\u00A0EUR')
  expect(alertSentence(ROW, ro, 'ro')).toBe('Scade sub 0,00012\u00A0EUR')
  const move: AlertRow = { ...ROW, rule: 'day-move-exceeds-pct', threshold: 2.5, currency: '' }
  expect(alertSentence(move, ro, 'ro')).toBe('Se mișcă cu peste 2,5% într-o zi')
})

test('the cooldown is told in the largest whole unit, with the Romanian "de"', () => {
  const told = (cooldownHours: number): string =>
    alertHistory({ ...ROW, cooldownHours }, 'UTC', ro, 'ro')
  expect(told(168)).toBe('Cel mult o dată pe săptămână · nu s-a declanșat încă')
  expect(told(48)).toStartWith('Cel mult o dată la 2 zile')
  expect(told(36)).toStartWith('Cel mult o dată la 36 de ore')
  expect(told(5)).toStartWith('Cel mult o dată la 5 ore')
})

test('a paused alert says so, and when it last fired', () => {
  const row = { ...ROW, paused: true, lastFiredAt: '2026-12-24T23:30:00.000Z' }
  expect(alertHistory(row, 'Europe/Bucharest', en, 'en')).toContain('Paused')
  expect(alertHistory(row, 'Europe/Bucharest', en, 'en')).toContain('25')
})

test('a new price alert is in the currency of the latest price, and is not added twice', () => {
  expect(newAlert('crosses-above', 5, BOARD)).toEqual({
    rule: 'crosses-above',
    threshold: 5,
    currency: 'EUR',
  })
  expect(newAlert('day-move-exceeds-pct', 5, BOARD)).toEqual({
    rule: 'day-move-exceeds-pct',
    threshold: 5,
  })
  expect(newAlert('enters-buy-zone', 0, BOARD)).toEqual({ rule: 'enters-buy-zone' })
  expect(newAlert('crosses-below', 0.000_12, BOARD)).toBeNull()
  expect(newAlert('crosses-below', 0.000_12, { ...BOARD, currency: 'USD' })).not.toBeNull()
})

test('a fired alert opens the note or the holding it watches', () => {
  expect(alertScreen('/research/7#alerts')).toBe('/research/7')
  expect(alertScreen('/holdings/12/edit#alerts')).toBe('/holding-alerts?id=12')
  expect(alertScreen(null)).toBeNull()
  expect(alertScreen('/calendar')).toBeNull()
})

test('a fired alert is told in the language of the app, and one it cannot read as it came', () => {
  const crossed = 'VWCE.DE crossed below 1200.50 at 1199.00 EUR'
  expect(firedText(crossed, ro, 'ro')).toBe('VWCE.DE a scăzut sub 1.200,5, la 1.199\u00A0EUR')
  expect(firedText('AAPL moved +6.0% from the previous close, at 105.00 USD', ro, 'ro')).toBe(
    'AAPL s-a mișcat cu +6% față de închiderea precedentă, la 105\u00A0USD',
  )
  expect(firedText('ASML.AS entered the buy zone at 620.00 EUR', en, 'en')).toBe(
    'ASML.AS entered the buy zone, at 620\u00A0EUR',
  )
  for (const text of ['Something else fired', 'AAPL crossed above 1.2.3 at 105.00 USD']) {
    expect(firedText(text, ro, 'ro')).toBe(text)
    expect(firedText(text, en, 'en')).toBe(text)
  }
})
