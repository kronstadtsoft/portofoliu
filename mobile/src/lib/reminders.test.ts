import { describe, expect, it } from 'bun:test'
import { buildReminderPlan } from './reminders'

describe('on-device reminder planner', () => {
  const now = new Date(2026, 11, 20, 14, 0, 0) // 20 Dec 2026, 14:00 local

  it('returns nothing when reminders are turned off', () => {
    const plan = buildReminderPlan(
      [{ title: 'ASML Q4', dateIso: '2026-12-22', typeLabel: 'Earnings', done: false }],
      2,
      { enabled: false, daysBefore: 1, staleCheckIn: true },
      now,
      'en',
    )
    expect(plan).toEqual([])
  })

  it('skips done and past events, schedules 1-day-before reminders and stale check-in', () => {
    const plan = buildReminderPlan(
      [
        { title: 'Past event', dateIso: '2026-12-18', typeLabel: 'Checkpoint', done: false },
        { title: 'Done event', dateIso: '2026-12-25', typeLabel: 'AGM', done: true },
        { title: 'ASML Q4', dateIso: '2026-12-22', typeLabel: 'Earnings', done: false },
        { title: 'TLV ex-div', dateIso: '2026-12-28', typeLabel: 'Ex-dividend', done: false },
      ],
      3,
      { enabled: true, daysBefore: 1, staleCheckIn: true },
      now,
      'en',
    )
    expect(plan).toHaveLength(3)
    expect(plan[0]?.title).toBe('ASML Q4')
    expect(plan[0]?.body).toBe('Tomorrow · Earnings')
    expect(plan[0]?.triggerAt.getDate()).toBe(21)
    expect(plan[0]?.triggerAt.getHours()).toBe(9)
    expect(plan[1]?.title).toBe('TLV ex-div')
    expect(plan[2]?.kind).toBe('stale')
    expect(plan[2]?.triggerAt.getMonth()).toBe(0) // January 2027
    expect(plan[2]?.triggerAt.getDate()).toBe(1)
  })

  it('keeps the check-in of today when the app opens early on the 1st', () => {
    const checkIn = (hour: number) =>
      buildReminderPlan(
        [],
        1,
        { enabled: true, daysBefore: 1, staleCheckIn: true },
        new Date(2026, 11, 1, hour, 0, 0),
        'en',
      )[0]?.triggerAt
    expect(checkIn(8)).toEqual(new Date(2026, 11, 1, 9, 30, 0, 0))
    expect(checkIn(10)).toEqual(new Date(2027, 0, 1, 9, 30, 0, 0))
  })

  it('formats morning-of reminders in Romanian', () => {
    const plan = buildReminderPlan(
      [{ title: 'ASML Q4', dateIso: '2026-12-22', typeLabel: 'Earnings', done: false }],
      0,
      { enabled: true, daysBefore: 0, staleCheckIn: true },
      now,
      'ro',
    )
    expect(plan).toHaveLength(1)
    expect(plan[0]?.body).toBe('Astăzi · Earnings')
    expect(plan[0]?.triggerAt.getDate()).toBe(22)
  })
})
