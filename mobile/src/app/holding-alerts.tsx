import { router, Stack, useLocalSearchParams } from 'expo-router'
import { Pressable, Text } from 'react-native'
import { useHoldingAlertsQuery } from '@/hooks/useLedger'
import { useI18n } from '@/i18n'
import { AlertsCard } from '@/ui/AlertsCard'
import { DisplayHeading, ErrorState, LoadingState, ScreenScroll } from '@/ui/primitives'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from '@/ui/theme'

export default function HoldingAlertsScreen() {
  const c = useColors()
  const { t } = useI18n()
  const params = useLocalSearchParams<{ id?: string }>()
  const id = Number(params.id ?? 0)
  const query = useHoldingAlertsQuery(id)
  const { data } = query

  return (
    <>
      <Stack.Screen
        options={{
          title: t.alerts.title,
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
      {data ? (
        <ScreenScroll keyboardAware={true} onRefresh={() => query.refetch()}>
          <DisplayHeading title={data.name} />
          <AlertsCard board={data.alerts} subject={{ holding: id }} timeZone={data.timeZone} />
        </ScreenScroll>
      ) : query.isLoading ? (
        <LoadingState label={t.common.loading} />
      ) : (
        <ErrorState query={query} />
      )}
    </>
  )
}
