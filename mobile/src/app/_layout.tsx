import { Fraunces_500Medium, Fraunces_600SemiBold, useFonts } from '@expo-google-fonts/fraunces'
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import * as Notifications from 'expo-notifications'
import {
  DarkTheme,
  DefaultTheme,
  type ErrorBoundaryProps,
  Stack,
  ThemeProvider,
  useRouter,
} from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import * as SystemUI from 'expo-system-ui'
import { useEffect, useMemo, useState } from 'react'
import { AppState, StatusBar as RNStatusBar, useColorScheme, View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { useCalendarQuery, useDashboardQuery, useInvalidateLedger } from '@/hooks/useLedger'
import { loadLangChoice, useI18n } from '@/i18n'
import { alertScreen } from '@/lib/alerts'
import { loadThemeChoice, useThemeLoaded } from '@/lib/appearance'
import { loadPrivacyPrefs } from '@/lib/privacy'
import { pushedLink, renewPushAlerts, settlePushAlerts, usePushAlertsOn } from '@/lib/pushAlerts'
import {
  configureLocalNotifications,
  loadReminderPrefs,
  syncLocalReminders,
  useReminderPrefs,
} from '@/lib/reminders'
import { SessionProvider, useSession } from '@/lib/session'
import { SignInScreen } from '@/screens/SignInScreen'
import { BiometricGate } from '@/ui/BiometricGate'
import { Cover } from '@/ui/Cover'
import { CrashScreen } from '@/ui/CrashScreen'
import { PrivacyShield } from '@/ui/PrivacyShield'
import { useColors } from '@/ui/theme'

/** A link can open the app on a sheet. The tabs then lie under it, so that closing it leads there. */
export const unstable_settings = { anchor: '(tabs)' }

void SplashScreen.preventAutoHideAsync().catch(() => undefined)
configureLocalNotifications()

/**
 * The only place that schedules reminders, because each sync replaces them all. It therefore reads
 * the whole calendar and the whole ledger, never what a filtered screen happens to show, and waits
 * for both rather than scheduling from half of them.
 */
function ReminderSync() {
  const { locale } = useI18n()
  const prefs = useReminderPrefs()
  const calendar = useCalendarQuery().data
  const upcoming = calendar?.reminders ?? calendar?.upcoming
  const staleCount = useDashboardQuery('30d').data?.staleCount

  useEffect(() => {
    if (upcoming !== undefined && staleCount !== undefined) {
      void syncLocalReminders(upcoming, staleCount, locale, prefs)
    }
  }, [upcoming, staleCount, locale, prefs])

  return null
}

/** Keeps the server's address of this phone current, and opens what a tapped alert is about. */
function PushAlerts() {
  const { locale } = useI18n()
  const { api, session } = useSession()
  const router = useRouter()
  const invalidate = useInvalidateLedger()
  const on = usePushAlertsOn(session?.user.id)
  const [active, setActive] = useState(AppState.currentState === 'active')
  const tapped = Notifications.useLastNotificationResponse()

  useEffect(() => {
    if (on) {
      void renewPushAlerts(api, locale)
    }
  }, [api, locale, on])

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) =>
      setActive(state === 'active'),
    )
    return () => subscription.remove()
  }, [])

  // An alert that arrives while the app is open also belongs in the inbox on screen.
  useEffect(() => {
    const subscription = Notifications.addNotificationReceivedListener((notification) => {
      if (pushedLink(notification.request.content.data) !== null) {
        void invalidate()
      }
    })
    return () => subscription.remove()
  }, [invalidate])

  useEffect(() => {
    const link = pushedLink(tapped?.notification.request.content.data)
    // Until the app is in front, a lock at its start may still keep the ledger from opening.
    if (link === null || !active) {
      return
    }
    // Forgotten once used, or the next sign-in would open it again.
    Notifications.clearLastNotificationResponse()
    void invalidate()
    router.navigate(alertScreen(link) ?? '/')
  }, [tapped, active, invalidate, router])

  return null
}

export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return <CrashScreen retry={retry} />
}

function AppGate() {
  const c = useColors()
  const { t } = useI18n()
  const scheme = useColorScheme()
  const { status } = useSession()
  const locked = status === 'locked'
  // A lock at the start of the app has no ledger to keep, and must not open one behind it.
  const [opened, setOpened] = useState(false)
  if (opened ? status === 'signed-out' : status === 'signed-in') {
    setOpened(!opened)
  }
  const remindersOn = useReminderPrefs().enabled
  const themeLoaded = useThemeLoaded()
  const [fontsLoaded] = useFonts({
    Fraunces_500Medium,
    Fraunces_600SemiBold,
  })

  useEffect(() => {
    void loadThemeChoice()
    void loadLangChoice()
    void loadPrivacyPrefs()
    void loadReminderPrefs()
  }, [])

  const isDark = scheme === 'dark'

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(c.paper).catch(() => undefined)
    RNStatusBar.setBarStyle(isDark ? 'light-content' : 'dark-content', true)
  }, [c.paper, isDark])

  // The header buttons iOS draws itself, such as Cancel, take their colours from here.
  const navigationTheme = useMemo(() => {
    const base = isDark ? DarkTheme : DefaultTheme
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: c.accent,
        background: c.paper,
        card: c.paper,
        text: c.ink,
        border: c.hairline,
      },
    }
  }, [c, isDark])

  const ready = themeLoaded && fontsLoaded && status !== 'booting'

  useEffect(() => {
    if (ready) {
      void SplashScreen.hideAsync().catch(() => undefined)
    }
  }, [ready])

  if (!ready) {
    return <View style={{ flex: 1, backgroundColor: c.paper }} />
  }

  return (
    <ThemeProvider value={navigationTheme}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {status === 'signed-out' ? <SignInScreen /> : null}
      {status === 'signed-in' || (locked && opened) ? (
        // Kept under the lock, so that text being typed is still there after it.
        <View
          style={{ flex: 1 }}
          pointerEvents={locked ? 'none' : 'auto'}
          accessibilityElementsHidden={locked}
          importantForAccessibility={locked ? 'no-hide-descendants' : 'auto'}
        >
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: c.paper },
              headerTintColor: c.ink,
              headerShadowVisible: false,
              headerBackButtonDisplayMode: 'minimal',
              statusBarStyle: isDark ? 'light' : 'dark',
              contentStyle: { backgroundColor: c.paper },
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="holding-form" options={{ presentation: 'modal', title: '' }} />
            <Stack.Screen name="alerts" options={{ presentation: 'modal', title: '' }} />
            <Stack.Screen name="holding-alerts" options={{ presentation: 'modal', title: '' }} />
            <Stack.Screen
              name="holding-transactions"
              options={{ presentation: 'modal', title: '' }}
            />
            <Stack.Screen name="holdings-import" options={{ presentation: 'modal', title: '' }} />
            <Stack.Screen
              name="transactions-import"
              options={{ presentation: 'modal', title: '' }}
            />
            <Stack.Screen name="activity" options={{ presentation: 'modal', title: '' }} />
            <Stack.Screen name="summary" options={{ presentation: 'modal', title: '' }} />
            <Stack.Screen name="return" options={{ presentation: 'modal', title: '' }} />
            <Stack.Screen name="exposure" options={{ presentation: 'modal', title: '' }} />
            <Stack.Screen name="exposure-form" options={{ presentation: 'modal', title: '' }} />
            <Stack.Screen name="transaction-form" options={{ presentation: 'modal', title: '' }} />
            <Stack.Screen name="targets-form" options={{ presentation: 'modal', title: '' }} />
            <Stack.Screen name="accounts" options={{ title: t.holdings.accountsTitle }} />
            <Stack.Screen name="account" options={{ title: t.holdings.account }} />
            <Stack.Screen name="account-form" options={{ presentation: 'modal', title: '' }} />
            <Stack.Screen name="research/[id]" options={{ title: '' }} />
            <Stack.Screen name="research-form" options={{ presentation: 'modal', title: '' }} />
            <Stack.Screen name="methodology" options={{ presentation: 'modal', title: '' }} />
            <Stack.Screen name="methodology-form" options={{ presentation: 'modal', title: '' }} />
            <Stack.Screen
              name="methodology-history"
              options={{ presentation: 'modal', title: '' }}
            />
            <Stack.Screen name="event-form" options={{ presentation: 'modal', title: '' }} />
          </Stack>
        </View>
      ) : null}
      {locked ? (
        <Cover>
          <BiometricGate keepsLedger={opened} />
        </Cover>
      ) : null}
      {status === 'signed-in' && remindersOn ? <ReminderSync /> : null}
      {status === 'signed-in' ? <PushAlerts /> : null}
      <PrivacyShield />
    </ThemeProvider>
  )
}

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 1,
            staleTime: 30_000,
          },
        },
      }),
  )

  useEffect(() => {
    const settle = () => void settlePushAlerts().catch(() => undefined)
    settle()
    const sub = AppState.addEventListener('change', (state) => {
      focusManager.setFocused(state === 'active')
      if (state === 'active') {
        settle()
      }
    })
    return () => sub.remove()
  }, [])

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <SessionProvider>
            <AppGate />
          </SessionProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
