import type { ExpectedHolding } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { withoutAnnounced } from '../app/lib/expected-dividends.server'

const dividend = (day: string, holdingId = 1) => ({ holdingId, name: 'Rail', day, amount: 10 })

const within = (
  dividends: readonly ReturnType<typeof dividend>[],
  payments: number,
  announced: Parameters<typeof withoutAnnounced>[1],
) => {
  const holdings = [1, 2].map((holdingId) => ({ holdingId, payments }) as ExpectedHolding)
  return withoutAnnounced({ dividends, holdings }, announced)
}

const days = (rows: readonly { readonly day: string }[]) => rows.map(({ day }) => day)

describe('withoutAnnounced', () => {
  it('lets one event stand for the nearest dividend of its holding', () => {
    const monthly = [dividend('2027-01-08'), dividend('2027-02-08'), dividend('2027-03-08')]

    expect(days(within(monthly, 12, [{ holdingId: 1, day: '2027-02-15' }]))).toEqual([
      '2027-01-08',
      '2027-03-08',
    ])
  })

  it('keeps the next monthly one when the event is about one that is late', () => {
    const monthly = [dividend('2027-02-15'), dividend('2027-03-15')]

    expect(within(monthly, 12, [{ holdingId: 1, day: '2027-01-20' }])).toEqual(monthly)
  })

  it('keeps the dividends of other holdings and those too far away', () => {
    const rows = [dividend('2027-05-13'), dividend('2027-05-13', 2)]

    expect(within(rows, 1, [{ holdingId: 1, day: '2027-05-20' }])).toEqual([rows[1]])
    expect(within(rows, 1, [{ holdingId: 1, day: '2027-08-20' }])).toEqual(rows)
  })
})
