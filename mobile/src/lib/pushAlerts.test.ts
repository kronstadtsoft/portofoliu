import { beforeEach, expect, mock, test } from 'bun:test'

let token = 'first'
let granted = true
let unregistered = 0
let offline = false
const secure = new Map<string, string>()

mock.module('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  getDevicePushTokenAsync: async () => ({ type: 'ios', data: token }),
  getPermissionsAsync: async () => ({ granted }),
  requestPermissionsAsync: async () => ({ granted }),
  setNotificationHandler: () => undefined,
  unregisterForNotificationsAsync: () => {
    if (offline) {
      return Promise.reject(new Error('offline'))
    }
    unregistered += 1
    return Promise.resolve()
  },
}))
mock.module('expo-secure-store', () => ({
  deleteItemAsync: (key: string) => {
    secure.delete(key)
    return Promise.resolve()
  },
  getItemAsync: (key: string) => Promise.resolve(secure.get(key) ?? null),
  setItemAsync: (key: string, value: string) => {
    secure.set(key, value)
    return Promise.resolve()
  },
}))

const {
  dropPushAlerts,
  loadPushAlerts,
  PUSH_KEY,
  pushedLink,
  renewPushAlerts,
  settlePushAlerts,
  turnPushAlertsOff,
  turnPushAlertsOn,
} = await import('./pushAlerts')

const MEMBER = 7

const stored = () => secure.get(PUSH_KEY) ?? null

let sent: unknown[] = []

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
  await settlePushAlerts()
  secure.clear()
  sent = []
  unregistered = 0
})

test('turning alerts on tells the server where the phone is, and remembers it', async () => {
  expect(await turnPushAlertsOn(api, MEMBER, 'ro', 'Alerte')).toBe(true)
  expect(sent).toEqual([{ platform: 'ios', token: 'first', locale: 'ro' }])
  expect(stored()).toBe('{"member":7,"token":"first"}')
})

test('alerts stay off when the member refuses, or the server cannot be told', async () => {
  granted = false
  expect(await turnPushAlertsOn(api, MEMBER, 'en', 'Alerts')).toBe(false)
  granted = true
  offline = true
  await expect(turnPushAlertsOn(api, MEMBER, 'en', 'Alerts')).rejects.toThrow('offline')
  expect(stored()).toBeNull()
  expect(sent).toEqual([])
})

test('a start sends the address again, and keeps a new one', async () => {
  await renewPushAlerts(api, 'en')
  expect(sent).toEqual([])
  await turnPushAlertsOn(api, MEMBER, 'en', 'Alerts')
  token = 'second'
  await renewPushAlerts(api, 'en')
  await renewPushAlerts(api, 'en')
  expect(sent).toHaveLength(2)
  expect(sent.at(-1)).toEqual({ platform: 'ios', token: 'second', locale: 'en' })
  expect(stored()).toBe('{"member":7,"token":"second"}')
})

test('an address that could not be given up without a network is given up later', async () => {
  await turnPushAlertsOn(api, MEMBER, 'en', 'Alerts')
  offline = true
  await turnPushAlertsOff(api)
  expect(stored()).toBeNull()
  await expect(settlePushAlerts()).rejects.toThrow('offline')
  expect(unregistered).toBe(0)

  offline = false
  await settlePushAlerts()
  await settlePushAlerts()
  expect(unregistered).toBe(1)
})

test('a sign-out while the server is being told leaves alerts off', async () => {
  const slow = {
    ...api,
    registerPushDevice: async (device: unknown) => {
      await answer(device)
      await dropPushAlerts()
    },
  }
  await turnPushAlertsOn(slow, MEMBER, 'en', 'Alerts')
  await settlePushAlerts()
  expect(stored()).toBeNull()
  expect(unregistered).toBe(1)
})

test('a late answer for the member before leaves the next one their alerts', async () => {
  let arrive: () => void = () => undefined
  const slow = {
    ...api,
    registerPushDevice: () =>
      new Promise<void>((resolve) => {
        arrive = () => {
          resolve()
        }
      }),
  }
  const before = turnPushAlertsOn(slow, MEMBER, 'en', 'Alerts')
  await new Promise((resolve) => setTimeout(resolve, 5))
  await dropPushAlerts()
  await turnPushAlertsOn(api, 8, 'en', 'Alerts')
  arrive()
  await before
  await settlePushAlerts()
  expect(stored()).toBe('{"member":8,"token":"first"}')
  expect(unregistered).toBe(0)
})

test('a start brings the setting back, unless the member has left by then', async () => {
  secure.set(PUSH_KEY, '{"member":7,"token":"first"}')
  await Promise.all([loadPushAlerts(), dropPushAlerts()])
  await renewPushAlerts(api, 'en')
  await settlePushAlerts()
  expect(sent).toEqual([])
  expect(stored()).toBeNull()
  expect(unregistered).toBe(1)

  secure.set(PUSH_KEY, '{"member":7,"token":"first"}')
  await loadPushAlerts()
  await renewPushAlerts(api, 'en')
  expect(sent).toHaveLength(1)
})

test('signing out hands over the address once', async () => {
  await turnPushAlertsOn(api, MEMBER, 'en', 'Alerts')
  expect(await dropPushAlerts()).toBe('first')
  expect(await dropPushAlerts()).toBeNull()
})

test('only a price alert names something to open', () => {
  expect(pushedLink({ source: 'portofoliu-price-alert', link: '/research/3' })).toBe('/research/3')
  expect(pushedLink({ source: 'portofoliu-local-reminder', kind: 'event' })).toBeNull()
  expect(pushedLink(undefined)).toBeNull()
})
