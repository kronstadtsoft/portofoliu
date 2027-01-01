import { PUSH_ALERT_CHANNEL, PUSH_ALERT_SOURCE } from '@portfolio/shared'
import * as Notifications from 'expo-notifications'
import { useSyncExternalStore } from 'react'
import { Platform } from 'react-native'
import * as v from 'valibot'
import type { ApiClient } from './api'
import type { LocaleCode } from './format'
import { requestNotificationPermission } from './reminders'
import { deleteSecureKey, readSecureJson, writeSecureJson } from './storage'

export const PUSH_KEY = 'portofoliu.push'

const OWED_KEY = 'portofoliu.push.owed'

const ANSWER_TIMEOUT_MS = 15_000

const PushSchema = v.object({ member: v.number(), token: v.string() })

/**
 * The member whose alerts this phone shows, with the address Apple or Google gave it. Null while
 * alerts are off.
 */
type Registration = v.InferOutput<typeof PushSchema>

let current: Registration | null = null
let endings = 0
/** What the server was last told since the app started, so that an unlock does not repeat it. */
let told: string | null = null
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function show(next: Registration | null): void {
  current = next
  for (const listener of listeners) {
    listener()
  }
}

async function keep(next: Registration): Promise<void> {
  show(next)
  await writeSecureJson(PUSH_KEY, next)
}

export async function loadPushAlerts(): Promise<void> {
  const before = endings
  const stored = await readSecureJson(PUSH_KEY, PushSchema)
  if (stored !== null && endings === before) {
    show(stored)
  }
}

export function usePushAlertsOn(member: number | undefined): boolean {
  return useSyncExternalStore(subscribe, () => current !== null && current.member === member)
}

type PushApi = Pick<ApiClient, 'registerPushDevice' | 'forgetPushDevice'>

/** Apple and Google may never answer without a network, so a wait for them has an end. */
async function inTime<T>(answer: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      answer,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('no answer in time')), ANSWER_TIMEOUT_MS)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

/** Tells the server where this phone is, unless the member signs out meanwhile. */
async function register(api: PushApi, member: number, locale: LocaleCode): Promise<void> {
  const before = endings
  await settlePushAlerts()
  const token = String((await inTime(Notifications.getDevicePushTokenAsync())).data)
  const telling = JSON.stringify([member, token, locale])
  if (endings === before && telling !== told) {
    await api.registerPushDevice({
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      token,
      locale,
    })
  }
  if (endings === before) {
    told = telling
    await keep({ member, token })
  } else if (current === null) {
    // Whoever turned alerts on since then has the address now.
    await giveUpAddress()
  }
}

let settling: Promise<void> = Promise.resolve()

/**
 * Gives up an address that still has to be given up. Android needs a network for it, so a phone
 * that was signed out without one tries again at every start and return to the app. Rejects while
 * it cannot be done.
 */
export function settlePushAlerts(): Promise<void> {
  // One after another, so that an address owed since the last look is not missed.
  settling = settling
    .catch(() => undefined)
    .then(async () => {
      if ((await readSecureJson(OWED_KEY, v.boolean())) === true) {
        await inTime(Notifications.unregisterForNotificationsAsync())
        await deleteSecureKey(OWED_KEY)
      }
    })
  return settling
}

async function giveUpAddress(): Promise<void> {
  await writeSecureJson(OWED_KEY, true)
  // Not waited for: without a network it can take long, and signing out must not.
  void settlePushAlerts().catch(() => undefined)
}

/** Turns alerts on for this phone. False when the member does not let the app notify them. */
export async function turnPushAlertsOn(
  api: PushApi,
  member: number,
  locale: LocaleCode,
  channelName: string,
): Promise<boolean> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(PUSH_ALERT_CHANNEL, {
      name: channelName,
      importance: Notifications.AndroidImportance.DEFAULT,
      lightColor: '#035844',
    })
  }
  if (!(await requestNotificationPermission())) {
    return false
  }
  await register(api, member, locale)
  return true
}

/** Tells the server again where this phone is, because Apple and Google may move it. */
export async function renewPushAlerts(api: PushApi, locale: LocaleCode): Promise<void> {
  const held = current
  if (held === null) {
    return
  }
  try {
    await register(api, held.member, locale)
  } catch {
    // The next start tries again. The server still has the address it had.
  }
}

/** Turns alerts off here, and answers the address the server should forget. */
export async function dropPushAlerts(): Promise<string | null> {
  const shown = current
  endings += 1
  told = null
  show(null)
  // A sign-out can come before the setting was read, as at a start with a session that ended.
  const held = shown ?? (await readSecureJson(PUSH_KEY, PushSchema))
  if (held === null) {
    return null
  }
  // The debt first: an app closed between the two would otherwise never give the address up.
  await giveUpAddress()
  await deleteSecureKey(PUSH_KEY)
  return held.token
}

export async function turnPushAlertsOff(api: PushApi): Promise<void> {
  const token = await dropPushAlerts()
  if (token !== null) {
    await api.forgetPushDevice(token).catch(() => undefined)
  }
}

/** What a tapped notification is about: a website address, or null when it is no price alert. */
export function pushedLink(data: unknown): string | null {
  const { source, link } = (data ?? {}) as Record<string, unknown>
  return source === PUSH_ALERT_SOURCE && typeof link === 'string' ? link : null
}
