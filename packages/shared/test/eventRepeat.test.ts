import { describe, expect, it } from 'vitest'
import { nextRepeat } from '../src/eventRepeat'

describe('nextRepeat', () => {
  it('goes one step on when the entry was done in time or early', () => {
    expect(nextRepeat('2026-03-15', 'quarterly', '2026-03-15')).toBe('2026-06-15')
    expect(nextRepeat('2026-03-15', 'yearly', '2026-02-01')).toBe('2027-03-15')
    expect(nextRepeat('2026-11-29', 'half-yearly', '2026-12-02')).toBe('2027-05-29')
  })

  it('stays on the last day of the month', () => {
    const days = ['2027-01-31']
    for (const _ of [1, 2, 3]) {
      days.push(nextRepeat(days.at(-1) ?? '', 'monthly', '2027-01-01'))
    }
    expect(days).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'])
    expect(nextRepeat('2027-01-30', 'monthly', '2027-01-30')).toBe('2027-02-28')
  })

  it('uses the last day of a month that is too short', () => {
    expect(nextRepeat('2027-01-31', 'monthly', '2027-01-31')).toBe('2027-02-28')
    expect(nextRepeat('2028-02-29', 'yearly', '2028-02-29')).toBe('2029-02-28')
  })

  it('leaves out the ones that were missed', () => {
    expect(nextRepeat('2026-01-31', 'monthly', '2026-06-30')).toBe('2026-07-31')
    expect(nextRepeat('2020-05-10', 'quarterly', '2027-01-01')).toBe('2027-02-10')
    expect(nextRepeat('2020-05-10', 'monthly', '2026-12-10')).toBe('2027-01-10')
  })
})
