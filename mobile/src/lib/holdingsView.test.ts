import { describe, expect, test } from 'bun:test'
import { en, ro } from '@/i18n/messages'
import { sinceDay } from './format'
import { closedDay, inLanguage, rowFlags } from './holdingsView'
import type { HoldingGroupView, HoldingRowView } from './types'

const ROW: HoldingRowView = {
  id: 1,
  name: 'Flat',
  symbol: null,
  currency: 'EUR',
  quantity: null,
  unitMultiplier: 1,
  value: null,
  owed: false,
  cost: null,
  gain: null,
  staleSince: null,
  flags: ['Not valued', 'no price'],
  closedOn: '3 Dec 2026',
  about: 'Broker Real estate',
  kind: 'real-estate',
  issues: ['missing-price'],
  closedAt: '2026-12-03T00:00:00.000Z',
}

const group = (key: string, title: string): HoldingGroupView => ({
  key,
  title,
  meta: ['Bank', 'Bank'],
  subtotal: 0,
  gross: 0,
  owed: 0,
  unvaluedCount: 1,
  rows: [ROW],
})

describe('holdings in Romanian', () => {
  const account = {
    id: 3,
    name: 'Savings',
    institution: 'BT',
    type: 'bank',
    currency: null,
    archived: true,
  }

  test('names groups, account types and kinds', () => {
    const [direct, kind, held] = inLanguage(
      [
        group('account:direct', 'Held directly'),
        group('kind:real-estate', 'Real estate'),
        group('account:3', 'Savings'),
      ],
      [account],
      ro,
      'ro',
    )
    expect(direct?.title).toBe(ro.common.heldDirectly)
    expect(kind?.title).toBe('Imobiliare')
    expect(held?.title).toBe('Savings')
    expect(held?.meta).toEqual(['BT', 'Bancă', ro.common.archived])
    expect(held?.rows[0]?.about).toBe('Broker Real estate Imobiliare')
  })

  test('words the flags and the closing day', () => {
    expect(rowFlags(ROW, ro, 'ro')).toEqual([ro.common.unvalued, 'fără preț'])
    expect(closedDay(ROW, 'ro')).toBe('3 dec. 2026')
  })

  test('keeps the wording of an answer cached before the raw values came', () => {
    const { kind: _kind, issues: _issues, closedAt: _closedAt, ...old } = ROW
    expect(rowFlags(old, en, 'en')).toEqual(['Not valued', 'no price'])
    expect(closedDay(old, 'en')).toBe('3 Dec 2026')
  })
})

test('a reading is dated in the member’s zone, and a dated value by its own day', () => {
  const day = 'Thu 24 Dec'
  expect(sinceDay({ at: '2026-12-24T23:30:00.000Z', day }, 'Europe/Bucharest', 'ro')).toBe(
    '25 dec. 2026',
  )
  expect(sinceDay({ at: '2026-12-24T00:00:00.000Z', day }, 'America/New_York', 'en')).toBe(
    '24 Dec 2026',
  )
  expect(sinceDay({ day }, 'UTC', 'ro')).toBe(day)
})
