import type { UseQueryResult } from '@tanstack/react-query'
import { Stack, useFocusEffect, useNavigation, useRoute } from 'expo-router'
import { type ReactNode, useCallback, useState } from 'react'
import { Platform, Pressable, Text } from 'react-native'
import { useI18n } from '@/i18n'
import { closeScreen } from '@/lib/closeScreen'
import { ErrorState, LoadingState, SavedCopy, ScreenScroll } from './primitives'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from './theme'

function DoneButton() {
  const c = useColors()
  const { t } = useI18n()
  return (
    <Pressable
      accessibilityRole="button"
      onPress={closeScreen}
      style={{ minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: space.sm }}
    >
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 16, color: c.accent }}>
        {t.common.done}
      </Text>
    </Pressable>
  )
}

const FULL_SCREENS: readonly string[] = ['(tabs)', 'accounts', 'account', 'research/[id]']

/**
 * A way out for a full screen without the back arrow: one that a tapped alert opened over a sheet,
 * which iOS then shows as a sheet of its own, or one that a link opened with nothing under it.
 */
export function useWayOut(): { readonly headerLeft?: () => ReactNode } {
  const navigation = useNavigation()
  const { key } = useRoute()
  const [stuck, setStuck] = useState(false)
  // The state that a render reads can be older than the screen itself.
  useFocusEffect(
    useCallback(() => {
      const routes = navigation.getState()?.routes ?? []
      const below = routes.slice(
        0,
        routes.findIndex((route) => route.key === key),
      )
      const overSheet = below.some(({ name }) => !FULL_SCREENS.includes(name))
      setStuck(below.length === 0 || (Platform.OS === 'ios' && overSheet))
    }, [navigation, key]),
  )
  return stuck ? { headerLeft: () => <DoneButton /> } : {}
}

/** The frame of a screen that slides up to show one record: a title, a way out, and its data. */
export function SheetScreen<T>({
  title,
  query,
  onRefresh = query.refetch,
  children,
}: {
  readonly title: string
  readonly query: UseQueryResult<T>
  /** For a screen that reads more than the query. */
  readonly onRefresh?: () => Promise<unknown>
  readonly children: (data: T) => ReactNode
}) {
  const { t } = useI18n()
  const { data } = query
  return (
    <>
      <Stack.Screen
        options={{
          title,
          // Android draws its back arrow on a sheet too, and Done already closes it.
          headerBackVisible: false,
          headerRight: () => <DoneButton />,
        }}
      />
      {data === undefined ? (
        query.isLoading ? (
          <LoadingState label={t.common.loading} />
        ) : (
          <ErrorState query={query} />
        )
      ) : (
        <ScreenScroll keyboardAware={true} onRefresh={onRefresh}>
          <SavedCopy query={query} />
          {children(data)}
        </ScreenScroll>
      )}
    </>
  )
}
