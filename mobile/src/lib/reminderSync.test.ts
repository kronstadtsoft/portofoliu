import { beforeEach, describe, expect, it, mock } from 'bun:test'
import type { CalendarEventView } from './types'

interface Scheduled {
  readonly identifier: string
  readonly content: { readonly title: string; readonly data: Record<string, unknown> }
}

let scheduled: Scheduled[] = []
let next = 0
const tick = () => new Promise((resolve) => setTimeout(resolve, 1))

mock.module('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  SchedulableTriggerInputTypes: { DATE: 'date', TIME_INTERVAL: 'timeInterval' },
  setNotificationHandler: () => undefined,
  setNotificationChannelAsync: async () => null,
  getPermissionsAsync: async () => ({ granted: true }),
  getAllScheduledNotificationsAsync: async () => {
    await tick()
    return [...scheduled]
  },
  cancelScheduledNotificationAsync: async (id: string) => {
    await tick()
    scheduled = scheduled.filter((item) => item.identifier !== id)
  },
  scheduleNotificationAsync: async ({ content }: { content: Scheduled['content'] }) => {
    await tick()
    next += 1
    scheduled.push({ identifier: String(next), content })
    return String(next)
  },
}))

const { cancelAllPortofoliuReminders, syncLocalReminders } = await import('./reminders')

const PREFS = { enabled: true, daysBefore: 1, staleCheckIn: false } as const

const events = (prefix: string): CalendarEventView[] =>
  [1, 2, 3, 4].map(
    (day) =>
      ({
        title: `${prefix}${day}`,
        iso: `2099-01-0${day + 1}`,
        type: 'earnings',
        done: false,
      }) as unknown as CalendarEventView,
  )

const titles = () => scheduled.map(({ content }) => content.title)

describe('scheduling reminders', () => {
  beforeEach(() => {
    scheduled = []
  })

  it('leaves only the newest set when two syncs overlap', async () => {
    const first = syncLocalReminders(events('old'), 0, 'en', PREFS)
    await new Promise((resolve) => setTimeout(resolve, 5))
    await Promise.all([first, syncLocalReminders(events('new'), 0, 'en', PREFS)])

    expect(titles()).toEqual(['new1', 'new2', 'new3', 'new4'])
  })

  it('leaves none when they are cancelled while a sync is running', async () => {
    const running = syncLocalReminders(events('old'), 0, 'en', PREFS)
    await new Promise((resolve) => setTimeout(resolve, 5))
    await Promise.all([running, cancelAllPortofoliuReminders()])

    expect(titles()).toEqual([])
  })
})
