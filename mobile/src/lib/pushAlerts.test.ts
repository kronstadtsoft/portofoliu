import { beforeEach, expect, mock, test } from 'bun:test'

let token = 'first'
let granted = true
let unregistered = 0
let stored: string | null = null

mock.module('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  getDevicePushTokenAsync: async () => ({ type: 'ios', data: token }),
  getPermissionsAsync: async () => ({ granted }),
  requestPermissionsAsync: async () => ({ granted }),
  setNotificationHandler: () => undefined,
  unregisterForNotificationsAsync: () => {
    unregistered += 1
    return Promise.resolve()
  },
}))
mock.module('expo-secure-store', () => ({
  deleteItemAsync: () => {
    stored = null
    return Promise.resolve()
  },
  getItemAsync: () => Promise.resolve(stored),
  setItemAsync: (_key: string, value: string) => {
    stored = value
    return Promise.resolve()
  },
}))

const { dropPushAlerts, pushedLink, renewPushAlerts, turnPushAlertsOff, turnPushAlertsOn } =
  await import('./pushAlerts')

let sent: unknown[] = []
let offline = false

const answer = (call: unknown) => {
  if (offline) {
    return Promise.reject(new Error('offline'))
  }
  sent.push(call)
  return Promise.resolve()
}

const api = {
  registerPushDevice: (device: unknown) => answer(device),
  forgetPushDevice: (forgotten: string) => answer({ forgotten }),
}

beforeEach(async () => {
  offline = false
  granted = true
  token = 'first'
  await dropPushAlerts()
  sent = []
  unregistered = 0
})

test('turning alerts on tells the server where the phone is, and remembers it', async () => {
  expect(await turnPushAlertsOn(api, 'ro', 'Alerte')).toBe(true)
  expect(sent).toEqual([{ platform: 'ios', token: 'first', locale: 'ro' }])
  expect(stored).toBe('{"token":"first"}')
})

test('alerts stay off when the member refuses, or the server cannot be told', async () => {
  granted = false
  expect(await turnPushAlertsOn(api, 'en', 'Alerts')).toBe(false)
  granted = true
  offline = true
  await expect(turnPushAlertsOn(api, 'en', 'Alerts')).rejects.toThrow('offline')
  expect(stored).toBeNull()
  expect(sent).toEqual([])
})

test('a start sends the address again, and keeps a new one', async () => {
  await renewPushAlerts(api, 'en')
  expect(sent).toEqual([])
  await turnPushAlertsOn(api, 'en', 'Alerts')
  token = 'second'
  await renewPushAlerts(api, 'en')
  expect(sent.at(-1)).toEqual({ platform: 'ios', token: 'second', locale: 'en' })
  expect(stored).toBe('{"token":"second"}')
})

test('turning alerts off works without a network', async () => {
  await turnPushAlertsOn(api, 'en', 'Alerts')
  offline = true
  await turnPushAlertsOff(api)
  expect(stored).toBeNull()
  expect(unregistered).toBe(1)
})

test('signing out hands over the address once', async () => {
  await turnPushAlertsOn(api, 'en', 'Alerts')
  expect(await dropPushAlerts()).toBe('first')
  expect(await dropPushAlerts()).toBeNull()
})

test('only a price alert names something to open', () => {
  expect(pushedLink({ source: 'portofoliu-price-alert', link: '/research/3' })).toBe('/research/3')
  expect(pushedLink({ source: 'portofoliu-local-reminder', kind: 'event' })).toBeNull()
  expect(pushedLink(undefined)).toBeNull()
})
