import { PUSH_ALERT_SOURCE } from '@portfolio/shared'
import * as Notifications from 'expo-notifications'
import { useSyncExternalStore } from 'react'
import { Platform } from 'react-native'
import * as v from 'valibot'
import type { ApiClient } from './api'
import type { LocaleCode } from './format'
import { requestNotificationPermission } from './reminders'
import { deleteSecureKey, readSecureJson, writeSecureJson } from './storage'

export const PUSH_KEY = 'portofoliu.push'

/** The price worker names the same channel. */
const CHANNEL_ID = 'portofoliu-alerts'

const PushSchema = v.object({ token: v.string() })

/** The address Apple or Google gave this phone while alerts are on, and null while they are off. */
let current: string | null = null
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

async function keep(token: string | null): Promise<void> {
  current = token
  for (const listener of listeners) {
    listener()
  }
  await (token === null ? deleteSecureKey(PUSH_KEY) : writeSecureJson(PUSH_KEY, { token }))
}

export async function loadPushAlerts(): Promise<void> {
  const stored = await readSecureJson(PUSH_KEY, PushSchema)
  if (stored !== null) {
    await keep(stored.token)
  }
}

export function usePushAlertsOn(): boolean {
  return useSyncExternalStore(subscribe, () => current !== null)
}

type PushApi = Pick<ApiClient, 'registerPushDevice' | 'forgetPushDevice'>

async function register(api: PushApi, locale: LocaleCode): Promise<string> {
  const { data } = await Notifications.getDevicePushTokenAsync()
  const token = String(data)
  await api.registerPushDevice({
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    token,
    locale,
  })
  return token
}

/** Turns alerts on for this phone. False when the member does not let the app notify them. */
export async function turnPushAlertsOn(
  api: PushApi,
  locale: LocaleCode,
  channelName: string,
): Promise<boolean> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: channelName,
      importance: Notifications.AndroidImportance.DEFAULT,
      lightColor: '#035844',
    })
  }
  if (!(await requestNotificationPermission())) {
    return false
  }
  await keep(await register(api, locale))
  return true
}

/** Tells the server again where this phone is, because Apple and Google may move it. */
export async function renewPushAlerts(api: PushApi, locale: LocaleCode): Promise<void> {
  const before = current
  if (before === null) {
    return
  }
  try {
    const token = await register(api, locale)
    if (current === before && token !== before) {
      await keep(token)
    }
  } catch {
    // The next start tries again. The server still has the address it had.
  }
}

/**
 * Turns alerts off here, and answers the address the server should forget. Giving it up at Apple
 * or Google ends the alerts even when the server cannot be told.
 */
export async function dropPushAlerts(): Promise<string | null> {
  const token = current
  if (token === null) {
    return null
  }
  // Not waited for: without a network it can take long, and signing out must not.
  void Notifications.unregisterForNotificationsAsync().catch(() => undefined)
  await keep(null)
  return token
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
