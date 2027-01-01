import { Ionicons } from '@expo/vector-icons'
import { Tabs } from 'expo-router'
import { Platform, StyleSheet, useWindowDimensions } from 'react-native'
import { fill, useI18n } from '@/i18n'
import { useColors } from '@/ui/theme'

const TABS = 5

/** How far Android's text size can grow a name before five of them no longer fit side by side. */
const MAX_NAME_SCALE = 1.15

export default function TabLayout() {
  const c = useColors()
  const { t } = useI18n()
  const { fontScale } = useWindowDimensions()
  // iOS shows a large copy of the name while it is held, and limits the bar itself.
  const grows = Platform.OS === 'android' ? Math.min(fontScale, MAX_NAME_SCALE) : 1

  // iOS gets no place from the tab bar except in English; Android says it in the phone's language.
  const spoken = (name: string, at: number): string =>
    Platform.OS === 'ios' ? fill(t.tabs.place, { name, at: String(at), count: String(TABS) }) : name

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.accent,
        tabBarInactiveTintColor: c.inkFaint,
        tabBarStyle: {
          backgroundColor: c.surface,
          borderTopColor: c.hairline,
          borderTopWidth: StyleSheet.hairlineWidth * 2,
        },
        tabBarAllowFontScaling: Platform.OS === 'ios',
        tabBarLabelStyle: {
          fontSize: 11 * grows,
          fontWeight: '600',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t.tabs.netWorth,
          tabBarAccessibilityLabel: spoken(t.tabs.netWorth, 1),
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="pie-chart-outline"
              size={size}
              color={typeof color === 'string' ? color : undefined}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="holdings"
        options={{
          title: t.tabs.holdings,
          tabBarAccessibilityLabel: spoken(t.tabs.holdings, 2),
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="layers-outline"
              size={size}
              color={typeof color === 'string' ? color : undefined}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="research"
        options={{
          title: t.tabs.research,
          tabBarAccessibilityLabel: spoken(t.tabs.research, 3),
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="document-text-outline"
              size={size}
              color={typeof color === 'string' ? color : undefined}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="calendar"
        options={{
          title: t.tabs.calendar,
          tabBarAccessibilityLabel: spoken(t.tabs.calendar, 4),
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="calendar-outline"
              size={size}
              color={typeof color === 'string' ? color : undefined}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: t.tabs.settings,
          tabBarAccessibilityLabel: spoken(t.tabs.settings, 5),
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="settings-outline"
              size={size}
              color={typeof color === 'string' ? color : undefined}
            />
          ),
        }}
      />
    </Tabs>
  )
}
