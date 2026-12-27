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

const TOKEN_TIMEOUT_MS = 15_000

const PushSchema = v.object({ member: v.number(), token: v.string() })

/**
 * The member whose alerts this phone shows, with the address Apple or Google gave it. Null while
 * alerts are off.
 */
type Registration = v.InferOutput<typeof PushSchema>

let current: Registration | null = null
let endings = 0
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

async function keep(next: Registration | null): Promise<void> {
  current = next
  for (const listener of listeners) {
    listener()
  }
  await (next === null ? deleteSecureKey(PUSH_KEY) : writeSecureJson(PUSH_KEY, next))
}

export async function loadPushAlerts(): Promise<void> {
  const before = endings
  const stored = await readSecureJson(PUSH_KEY, PushSchema)
  if (stored !== null && endings === before) {
    await keep(stored)
  }
}

export function usePushAlertsOn(member: number | undefined): boolean {
  return useSyncExternalStore(subscribe, () => current !== null && current.member === member)
}

type PushApi = Pick<ApiClient, 'registerPushDevice' | 'forgetPushDevice'>

/** Apple never answers without a network, so the wait for an address has an end. */
async function deviceToken(): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const { data } = await Promise.race([
      Notifications.getDevicePushTokenAsync(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('no push token in time')), TOKEN_TIMEOUT_MS)
      }),
    ])
    return String(data)
  } finally {
    clearTimeout(timer)
  }
}

async function register(api: PushApi, locale: LocaleCode): Promise<string> {
  await settlePushAlerts()
  const token = await deviceToken()
  await api.registerPushDevice({
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    token,
    locale,
  })
  return token
}

let settling: Promise<void> | null = null

/**
 * Gives up an address that still has to be given up. Android needs a network for it, so a phone
 * that was signed out without one tries again at every start and return to the app. Rejects while
 * it cannot be done.
 */
export function settlePushAlerts(): Promise<void> {
  settling ??= (async () => {
    if ((await readSecureJson(OWED_KEY, v.boolean())) === true) {
      await Notifications.unregisterForNotificationsAsync()
      await deleteSecureKey(OWED_KEY)
    }
  })().finally(() => {
    settling = null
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
  const before = endings
  const token = await register(api, locale)
  if (endings !== before) {
    // The member signed out while the server was being told.
    await giveUpAddress()
    return true
  }
  await keep({ member, token })
  return true
}

/** Tells the server again where this phone is, because Apple and Google may move it. */
export async function renewPushAlerts(api: PushApi, locale: LocaleCode): Promise<void> {
  const held = current
  const before = endings
  if (held === null) {
    return
  }
  try {
    const token = await register(api, locale)
    if (endings !== before) {
      await giveUpAddress()
    } else if (token !== held.token) {
      await keep({ ...held, token })
    }
  } catch {
    // The next start tries again. The server still has the address it had.
  }
}

/** Turns alerts off here, and answers the address the server should forget. */
export async function dropPushAlerts(): Promise<string | null> {
  const held = current
  endings += 1
  await keep(null)
  if (held === null) {
    return null
  }
  await giveUpAddress()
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
