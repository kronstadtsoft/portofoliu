import type { UseQueryResult } from '@tanstack/react-query'
import { router, Stack } from 'expo-router'
import type { ReactNode } from 'react'
import { Pressable, Text } from 'react-native'
import { useI18n } from '@/i18n'
import { ErrorState, LoadingState, SavedCopy, ScreenScroll } from './primitives'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from './theme'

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
  const c = useColors()
  const { t } = useI18n()
  const { data } = query
  return (
    <>
      <Stack.Screen
        options={{
          title,
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.back()}
              style={{ minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: space.sm }}
            >
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{ fontSize: 16, color: c.accent }}
              >
                {t.common.done}
              </Text>
            </Pressable>
          ),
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
