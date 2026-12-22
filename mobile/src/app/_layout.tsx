import { Fraunces_500Medium, Fraunces_600SemiBold, useFonts } from '@expo-google-fonts/fraunces'
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { type ErrorBoundaryProps, Stack } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import * as SystemUI from 'expo-system-ui'
import { useEffect, useState } from 'react'
import { AppState, StatusBar as RNStatusBar, useColorScheme, View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { loadLangChoice, useI18n } from '@/i18n'
import { loadThemeChoice, useThemeLoaded } from '@/lib/appearance'
import { loadPrivacyPrefs } from '@/lib/privacy'
import {
  configureLocalNotifications,
  loadReminderPrefs,
  syncLocalReminders,
  useReminderPrefs,
} from '@/lib/reminders'
import { SessionProvider, useSession } from '@/lib/session'
import { SignInScreen } from '@/screens/SignInScreen'
import { BiometricGate } from '@/ui/BiometricGate'
import { CrashScreen } from '@/ui/CrashScreen'
import { PrivacyShield } from '@/ui/PrivacyShield'
import { useColors } from '@/ui/theme'

void SplashScreen.preventAutoHideAsync().catch(() => undefined)
configureLocalNotifications()

function ReminderSync() {
  const { status, api } = useSession()
  const { locale } = useI18n()
  const prefs = useReminderPrefs()

  useEffect(() => {
    if (status !== 'signed-in' || !prefs.enabled) {
      return
    }
    let cancelled = false
    void Promise.all([
      api.getCalendar().catch(() => null),
      api.getDashboard('30d').catch(() => null),
    ]).then(([cal, dash]) => {
      if (cancelled || cal === null) {
        return
      }
      void syncLocalReminders(cal.upcoming, dash?.staleCount ?? 0, locale, prefs)
    })
    return () => {
      cancelled = true
    }
  }, [status, api, prefs, locale])

  return null
}

export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return <CrashScreen retry={retry} />
}

function AppGate() {
  const c = useColors()
  const scheme = useColorScheme()
  const { status } = useSession()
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
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {status === 'signed-out' ? (
        <SignInScreen />
      ) : status === 'locked' ? (
        <BiometricGate />
      ) : (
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
          <Stack.Screen name="accounts" options={{ title: 'Accounts' }} />
          <Stack.Screen name="account-form" options={{ presentation: 'modal', title: '' }} />
          <Stack.Screen name="research/[id]" options={{ title: '' }} />
          <Stack.Screen name="research-form" options={{ presentation: 'modal', title: '' }} />
          <Stack.Screen name="event-form" options={{ presentation: 'modal', title: '' }} />
        </Stack>
      )}
      <ReminderSync />
      <PrivacyShield />
    </>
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
    const sub = AppState.addEventListener('change', (state) => {
      focusManager.setFocused(state === 'active')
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
