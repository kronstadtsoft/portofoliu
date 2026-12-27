import { mock } from 'bun:test'

// Baseline stubs for React Native / Expo modules when running pure unit tests under Bun outside
// Metro. Test files that override any module via mock.module() run in their own Bun subprocess
// (see mobile/scripts/run-tests.ts) so overrides cannot bleed across files.
Object.assign(globalThis, { __DEV__: false })

mock.module('react-native', () => ({
  Alert: { alert: () => undefined },
  Appearance: { setColorScheme: () => undefined },
  Keyboard: {
    addListener: () => ({ remove: () => undefined }),
    dismiss: () => undefined,
    isVisible: () => false,
  },
  Platform: { OS: 'ios' },
  useColorScheme: () => 'light',
  useWindowDimensions: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }),
}))
mock.module('expo-constants', () => ({ default: {} }))
mock.module('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  CryptoEncoding: { BASE64: 'base64', HEX: 'hex' },
  digestStringAsync: (_algo: string, value: string) => {
    const hash = new Bun.CryptoHasher('sha256')
    hash.update(value)
    return Promise.resolve(hash.digest('base64'))
  },
  getRandomBytes: (count: number) => crypto.getRandomValues(new Uint8Array(count)),
}))
mock.module('expo-file-system', () => ({
  Directory: {},
  File: {},
  Paths: { cache: '', document: '' },
}))
mock.module('expo-haptics', () => ({
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium' },
  NotificationFeedbackType: { Error: 'error', Success: 'success', Warning: 'warning' },
  impactAsync: async () => undefined,
  notificationAsync: async () => undefined,
  selectionAsync: async () => undefined,
}))
mock.module('expo-local-authentication', () => ({
  authenticateAsync: async () => ({ success: true }),
  hasHardwareAsync: async () => true,
  isEnrolledAsync: async () => true,
}))
mock.module('expo-localization', () => ({ getLocales: () => [{ languageCode: 'en' }] }))
mock.module('expo-router', () => ({ router: { push: () => undefined, replace: () => undefined } }))
mock.module('expo-secure-store', () => ({
  deleteItemAsync: async () => undefined,
  getItemAsync: async () => null,
  setItemAsync: async () => undefined,
}))
mock.module('expo-sharing', () => ({
  isAvailableAsync: async () => true,
  shareAsync: async () => undefined,
}))
mock.module('expo-calendar', () => ({
  CalendarDialogResultActions: { canceled: 'canceled', saved: 'saved' },
  getDefaultCalendarSync: () => ({
    addEventWithForm: async () => ({ action: 'saved' }),
  }),
  requestCalendarPermissions: async () => ({ granted: true }),
}))
mock.module('expo-calendar/legacy', () => ({
  createEventInCalendarAsync: async () => ({ action: 'saved' }),
}))
mock.module('expo-document-picker', () => ({
  getDocumentAsync: async () => ({ canceled: true, assets: null }),
}))
mock.module('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  SchedulableTriggerInputTypes: { DATE: 'date', TIME_INTERVAL: 'timeInterval' },
  cancelScheduledNotificationAsync: async () => undefined,
  dismissAllNotificationsAsync: async () => undefined,
  getAllScheduledNotificationsAsync: async () => [],
  getPermissionsAsync: async () => ({ granted: false }),
  requestPermissionsAsync: async () => ({ granted: false }),
  scheduleNotificationAsync: async () => 'mock-id',
  setNotificationChannelAsync: async () => null,
  setNotificationHandler: () => undefined,
  unregisterForNotificationsAsync: async () => undefined,
  getDevicePushTokenAsync: async () => ({ type: 'ios', data: '' }),
}))
mock.module('expo-screen-capture', () => ({
  allowScreenCaptureAsync: async () => undefined,
  preventScreenCaptureAsync: async () => undefined,
}))
mock.module('expo-apple-authentication', () => ({
  AppleAuthenticationButton: () => null,
  AppleAuthenticationButtonStyle: { BLACK: 0, WHITE: 1, WHITE_OUTLINE: 2 },
  AppleAuthenticationButtonType: { CONTINUE: 0, SIGN_IN: 1, SIGN_UP: 2 },
  AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
  isAvailableAsync: async () => false,
  signInAsync: async () => ({ identityToken: null, authorizationCode: null, fullName: null }),
}))
mock.module('expo-web-browser', () => ({
  maybeCompleteAuthSession: () => ({ type: 'failed' }),
  openAuthSessionAsync: async () => ({ type: 'cancel' }),
  openBrowserAsync: async () => ({ type: 'cancel' }),
}))
