import * as Calendar from 'expo-calendar'
import { createEventInCalendarAsync as createEventInAndroidCalendar } from 'expo-calendar/legacy'
import * as Notifications from 'expo-notifications'
import { useSyncExternalStore } from 'react'
import { Platform } from 'react-native'
import * as v from 'valibot'
import { counted } from '@/i18n'
import { LABELS, labelOf } from '@/i18n/labels'
import type { LocaleCode } from './format'
import { deleteSecureKey, readSecureJson, writeSecureJson } from './storage'
import type { CalendarEventView } from './types'

export const REMINDERS_KEY = 'portofoliu.reminders'
const REMINDER_SOURCE = 'portofoliu-local-reminder'
const CHANNEL_ID = 'portofoliu-reminders'
const MAX_SCHEDULED_EVENTS = 20

const ReminderPrefsSchema = v.object({
  enabled: v.boolean(),
  daysBefore: v.union([v.literal(0), v.literal(1)]),
  staleCheckIn: v.boolean(),
})

export type ReminderPrefs = v.InferOutput<typeof ReminderPrefsSchema>

const DEFAULT_PREFS: ReminderPrefs = {
  enabled: false,
  daysBefore: 1,
  staleCheckIn: true,
}

let current: ReminderPrefs = DEFAULT_PREFS
let scheduledCount = 0
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) {
    listener()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function configureLocalNotifications(): void {
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: false,
        shouldSetBadge: false,
      }),
    })
  } catch {
    // Ignore in unit tests or unsupported runtimes.
  }
}

async function ensureChannel(): Promise<void> {
  if (Platform.OS !== 'android') {
    return
  }
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Portofoliu reminders',
    importance: Notifications.AndroidImportance.DEFAULT,
    vibrationPattern: [0, 120],
    lightColor: '#035844',
  })
}

export async function loadReminderPrefs(): Promise<void> {
  const stored = await readSecureJson(REMINDERS_KEY, ReminderPrefsSchema)
  if (stored !== null) {
    current = stored
    emit()
  }
}

export function useReminderPrefs(): ReminderPrefs {
  return useSyncExternalStore(subscribe, () => current)
}

export function useScheduledReminderCount(): number {
  return useSyncExternalStore(subscribe, () => scheduledCount)
}

let latestRequest = 0
let queue: Promise<unknown> = Promise.resolve()

/**
 * Runs one change to the scheduled reminders at a time. Each replaces them all, so two at once
 * would leave both sets; `isLatest` lets a long one stop when a newer request is waiting.
 */
function enqueue<T>(change: (isLatest: () => boolean) => Promise<T>): Promise<T> {
  latestRequest += 1
  const request = latestRequest
  const result = queue.then(() => change(() => request === latestRequest))
  queue = result.catch(() => undefined)
  return result
}

export function cancelAllPortofoliuReminders(): Promise<void> {
  return enqueue(clearReminders)
}

async function clearReminders(): Promise<void> {
  try {
    const existing = await Notifications.getAllScheduledNotificationsAsync()
    await Promise.all(
      existing
        .filter((req) => req.content.data?.['source'] === REMINDER_SOURCE)
        .map((req) => Notifications.cancelScheduledNotificationAsync(req.identifier)),
    )
  } catch {
    // Best-effort cleanup.
  }
  scheduledCount = 0
  emit()
}

export async function resetReminderPrefs(): Promise<void> {
  current = DEFAULT_PREFS
  await cancelAllPortofoliuReminders()
  await deleteSecureKey(REMINDERS_KEY)
  emit()
}

async function requestReminderPermission(): Promise<boolean> {
  await ensureChannel()
  return requestNotificationPermission()
}

export async function requestNotificationPermission(): Promise<boolean> {
  const existing = await Notifications.getPermissionsAsync()
  if (existing.granted) {
    return true
  }
  const asked = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowBadge: false, allowSound: false },
  })
  return asked.granted
}

export async function updateReminderPrefs(
  patch: Partial<ReminderPrefs>,
): Promise<{ ok: boolean; denied?: boolean }> {
  const next: ReminderPrefs = { ...current, ...patch }
  if (next.enabled && !current.enabled) {
    const granted = await requestReminderPermission()
    if (!granted) {
      return { ok: false, denied: true }
    }
  }
  current = next
  emit()
  await writeSecureJson(REMINDERS_KEY, next)
  if (!next.enabled) {
    await cancelAllPortofoliuReminders()
  }
  return { ok: true }
}

export interface PlannedReminder {
  readonly title: string
  readonly body: string
  readonly triggerAt: Date
  readonly kind: 'event' | 'stale'
}

const STALE_EN = {
  one: 'One valuation in your ledger is due for a quiet review.',
  other: '{n} valuations in your ledger are due for a quiet review.',
}

const STALE_RO = {
  one: 'O evaluare din registrul tău are nevoie de o actualizare.',
  other: '{n} evaluări din registrul tău au nevoie de o actualizare.',
  many: '{n} de evaluări din registrul tău au nevoie de o actualizare.',
}

export function buildReminderPlan(
  events: readonly {
    readonly title: string
    readonly dateIso: string
    readonly typeLabel: string
    readonly done: boolean
  }[],
  staleCount: number,
  prefs: ReminderPrefs,
  now: Date,
  locale: LocaleCode,
): PlannedReminder[] {
  if (!prefs.enabled) {
    return []
  }
  const planned: PlannedReminder[] = []
  const nowMs = now.getTime()

  for (const ev of events) {
    if (ev.done) {
      continue
    }
    const [y, m, d] = ev.dateIso.slice(0, 10).split('-').map(Number)
    if (!y || !m || !d) {
      continue
    }
    const fire = new Date(y, m - 1, d - prefs.daysBefore, 9, 0, 0, 0)
    if (fire.getTime() <= nowMs) {
      continue
    }
    const whenText =
      prefs.daysBefore === 1
        ? locale === 'ro'
          ? 'Mâine'
          : 'Tomorrow'
        : locale === 'ro'
          ? 'Astăzi'
          : 'Today'
    planned.push({
      title: ev.title,
      body: `${whenText} · ${ev.typeLabel}`,
      triggerAt: fire,
      kind: 'event',
    })
    if (planned.length >= MAX_SCHEDULED_EVENTS) {
      break
    }
  }

  if (prefs.staleCheckIn && staleCount > 0) {
    // Calm monthly check-in on the 1st at 09:30 local time. Early on the 1st, that is today.
    const firstOf = (month: number) => new Date(now.getFullYear(), month, 1, 9, 30, 0, 0)
    const thisFirst = firstOf(now.getMonth())
    const nextFirst = thisFirst > now ? thisFirst : firstOf(now.getMonth() + 1)
    planned.push({
      title: locale === 'ro' ? 'Verificare valori Portofoliu' : 'Portofoliu valuation check-in',
      body: locale === 'ro' ? counted(STALE_RO, staleCount) : counted(STALE_EN, staleCount),
      triggerAt: nextFirst,
      kind: 'stale',
    })
  }

  return planned
}

export function syncLocalReminders(
  events: readonly CalendarEventView[],
  staleCount: number,
  locale: LocaleCode,
  prefs: ReminderPrefs = current,
): Promise<number> {
  return enqueue((isLatest) => replaceReminders(events, staleCount, locale, prefs, isLatest))
}

async function replaceReminders(
  events: readonly CalendarEventView[],
  staleCount: number,
  locale: LocaleCode,
  prefs: ReminderPrefs,
  isLatest: () => boolean,
): Promise<number> {
  if (!isLatest()) {
    return scheduledCount
  }
  if (!prefs.enabled) {
    await clearReminders()
    return 0
  }
  const perms = await Notifications.getPermissionsAsync().catch(() => ({ granted: false }))
  if (!perms.granted) {
    return 0
  }
  await ensureChannel()
  await clearReminders()

  const plan = buildReminderPlan(
    events.map((ev) => ({
      title: ev.title,
      dateIso: ev.iso ?? ev.date ?? '',
      typeLabel: labelOf(LABELS[locale].eventType, ev.type),
      done: ev.done,
    })),
    staleCount,
    prefs,
    new Date(),
    locale,
  )

  let count = 0
  for (const item of plan) {
    if (!isLatest()) {
      break
    }
    try {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: item.title,
          body: item.body,
          data: { source: REMINDER_SOURCE, kind: item.kind },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: item.triggerAt,
          channelId: Platform.OS === 'android' ? CHANNEL_ID : undefined,
        },
      })
      count += 1
    } catch {
      // Skip any single invalid trigger without aborting the batch.
    }
  }

  scheduledCount = count
  emit()
  return count
}

export async function schedulePreviewReminder(locale: LocaleCode): Promise<boolean> {
  const granted = await requestReminderPermission()
  if (!granted) {
    return false
  }
  await ensureChannel()
  await Notifications.scheduleNotificationAsync({
    content: {
      title: locale === 'ro' ? 'Memento Portofoliu' : 'Portofoliu reminder',
      body:
        locale === 'ro'
          ? 'Mementourile locale din calendar sunt active pe acest telefon.'
          : 'On-device calendar reminders are active on this phone.',
      data: { source: REMINDER_SOURCE, kind: 'preview' },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: 3,
      channelId: Platform.OS === 'android' ? CHANNEL_ID : undefined,
    },
  })
  return true
}

/**
 * Opens the native iOS / Android calendar editor prefilled with a Portofoliu event.
 * Keeps full control with the user and writes nothing without their confirmation.
 */
export async function addEventToDeviceCalendar(ev: {
  readonly title: string
  readonly dateIso: string
  readonly typeLabel: string
  readonly notes?: string | null
}): Promise<'saved' | 'cancelled' | 'unavailable'> {
  const [y, m, d] = ev.dateIso.slice(0, 10).split('-').map(Number)
  if (!y || !m || !d) {
    return 'unavailable'
  }
  try {
    const startDate = new Date(y, m - 1, d, 9, 0, 0)
    const endDate = new Date(y, m - 1, d, 10, 0, 0)
    const noteParts = [ev.typeLabel, ev.notes?.trim() || '', 'Portofoliu'].filter(Boolean)
    const details = {
      title: ev.title,
      startDate,
      endDate,
      allDay: true,
      notes: noteParts.join(' · '),
    }
    if (Platform.OS === 'ios') {
      const perm = await Calendar.requestCalendarPermissions()
      if (!perm.granted) {
        return 'unavailable'
      }
      const cal = Calendar.getDefaultCalendarSync()
      const result = await cal.addEventWithForm(details)
      return result.action === Calendar.CalendarDialogResultActions.canceled ? 'cancelled' : 'saved'
    }
    const result = await createEventInAndroidCalendar(details)
    return result.action === Calendar.CalendarDialogResultActions.canceled ? 'cancelled' : 'saved'
  } catch {
    return 'unavailable'
  }
}
