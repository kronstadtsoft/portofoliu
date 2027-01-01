import { type FiredAlertLine, firedText } from '@portfolio/shared'
import { router } from 'expo-router'
import type { ReactNode } from 'react'
import { Pressable, type StyleProp, StyleSheet, Text, View, type ViewStyle } from 'react-native'
import { useI18n } from '@/i18n'
import { alertScreen } from '@/lib/alerts'
import { formatStamp } from '@/lib/format'
import { Button } from './primitives'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from './theme'

/** Opens what an alert is about, or is plain text where the phone has no screen for it. */
export function AlertLink({
  to,
  style,
  children,
}: {
  /** The website address that the server gives. */
  readonly to: string | null
  readonly style: StyleProp<ViewStyle>
  readonly children: ReactNode
}) {
  const screen = alertScreen(to)
  return screen === null ? (
    <View style={style}>{children}</View>
  ) : (
    <Pressable accessibilityRole="link" onPress={() => router.push(screen)} style={style}>
      {children}
    </Pressable>
  )
}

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
  const text = firedText(alert.message, locale)
  return (
    <View style={[styles.row, { borderTopColor: c.hairline }]}>
      <AlertLink to={alert.manageAt} style={styles.text}>
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 14, color: c.ink }}>
          {text}
        </Text>
        {alert.firedAt ? (
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 12, color: c.inkFaint }}>
            {formatStamp(alert.firedAt, timeZone, locale)}
          </Text>
        ) : null}
      </AlertLink>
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
  text: { flex: 1, gap: 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.sm,
    minHeight: TOUCH,
  },
})
