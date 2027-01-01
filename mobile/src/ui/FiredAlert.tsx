import { type FiredAlertLine, firedText } from '@portfolio/shared'
import { router } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useI18n } from '@/i18n'
import { alertScreen } from '@/lib/alerts'
import { formatStamp } from '@/lib/format'
import { Button } from './primitives'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from './theme'

/** One alert that fired. It opens what it is about, and can be cleared where `onClear` is given. */
export function FiredAlert({
  alert,
  timeZone,
  busy = false,
  onClear,
}: {
  readonly alert: FiredAlertLine
  readonly timeZone: string
  readonly busy?: boolean
  readonly onClear?: () => void
}) {
  const c = useColors()
  const { t, locale } = useI18n()
  const screen = alertScreen(alert.manageAt)
  const text = firedText(alert.message, locale)
  return (
    <View style={[styles.row, { borderTopColor: c.hairline }]}>
      <Pressable
        accessibilityRole="link"
        disabled={screen === null}
        onPress={() => {
          if (screen !== null) {
            router.push(screen)
          }
        }}
        style={{ flex: 1, gap: 2 }}
      >
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 14, color: c.ink }}>
          {text}
        </Text>
        {alert.firedAt ? (
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 12, color: c.inkFaint }}>
            {formatStamp(alert.firedAt, timeZone, locale)}
          </Text>
        ) : null}
      </Pressable>
      {onClear === undefined ? null : (
        <Button
          label={t.dashboard.clearAlert}
          accessibilityLabel={`${t.dashboard.clearAlert}: ${text}`}
          variant="quiet"
          compact={true}
          disabled={busy}
          onPress={onClear}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.sm,
    minHeight: TOUCH,
  },
})
