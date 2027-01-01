import type { UseQueryResult } from '@tanstack/react-query'
import { router, Stack, useFocusEffect, useNavigation, useRoute } from 'expo-router'
import { type ReactNode, useCallback, useState } from 'react'
import { Platform, Pressable, Text } from 'react-native'
import { useI18n } from '@/i18n'
import { ErrorState, LoadingState, SavedCopy, ScreenScroll } from './primitives'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from './theme'

function DoneButton() {
  const c = useColors()
  const { t } = useI18n()
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.back()}
      style={{ minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: space.sm }}
    >
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 16, color: c.accent }}>
        {t.common.done}
      </Text>
    </Pressable>
  )
}

const FULL_SCREENS: readonly string[] = ['(tabs)', 'accounts', 'research/[id]']

/**
 * A way out for a full screen that a tapped alert opened over a sheet. iOS then shows it as a sheet
 * of its own, without the back arrow.
 */
export function useWayOut(): { readonly headerLeft?: () => ReactNode } {
  const navigation = useNavigation()
  const { key } = useRoute()
  const [overSheet, setOverSheet] = useState(false)
  // The state that a render reads can be older than the screen itself.
  useFocusEffect(
    useCallback(() => {
      const routes = navigation.getState()?.routes ?? []
      const below = routes.slice(
        0,
        routes.findIndex((route) => route.key === key),
      )
      setOverSheet(below.some(({ name }) => !FULL_SCREENS.includes(name)))
    }, [navigation, key]),
  )
  return Platform.OS === 'ios' && overSheet ? { headerLeft: () => <DoneButton /> } : {}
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
