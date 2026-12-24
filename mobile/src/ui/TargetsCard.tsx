import type { CurrencyCode, TargetRow } from '@portfolio/shared'
import { router } from 'expo-router'
import { StyleSheet, Text, View } from 'react-native'
import { fill, useI18n } from '@/i18n'
import { formatMoney, formatNumber, rounded } from '@/lib/format'
import { maskMoney } from '@/lib/privacy'
import { Button, Card, Kicker, MonoText } from './primitives'
import { MAX_FONT_SCALE, space, useColors } from './theme'

const POINT_DIGITS = 1

/** How far each category is from the share the member wants, in points and in money. */
export function TargetsCard({
  rows,
  currency,
  hideAmounts,
}: {
  readonly rows: readonly TargetRow[]
  readonly currency: CurrencyCode
  readonly hideAmounts: boolean
}) {
  const c = useColors()
  const { t, locale } = useI18n()
  const percent = (value: number) => `${formatNumber(value, POINT_DIGITS, locale)}%`

  return (
    <Card style={{ gap: space.md }}>
      <View style={styles.heading}>
        <Kicker>{t.targets.title}</Kicker>
        <Button
          label={t.targets.change}
          accessibilityLabel={`${t.targets.change}: ${t.targets.title}`}
          variant="quiet"
          compact={true}
          onPress={() => router.push('/targets-form')}
        />
      </View>
      {rows.map((row) => {
        const points = rounded(row.points, POINT_DIGITS)
        const distance =
          points === 0
            ? t.targets.onTarget
            : fill(points > 0 ? t.targets.over : t.targets.under, {
                points: formatNumber(Math.abs(points), POINT_DIGITS, locale),
              })
        return (
          <View key={row.key} style={[styles.row, { borderTopColor: c.hairline }]}>
            <View style={{ flexShrink: 1, gap: 2 }}>
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{ fontSize: 14, fontWeight: '600', color: c.ink }}
              >
                {t.dashboard.categories[row.key]}
              </Text>
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{ fontSize: 12, color: c.inkSoft }}
              >
                {fill(t.targets.now, { now: percent(row.share), target: percent(row.target) })}
              </Text>
            </View>
            <View style={{ flexShrink: 1, alignItems: 'flex-end', gap: 2 }}>
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{ fontSize: 13, color: c.ink, textAlign: 'right' }}
              >
                {distance}
              </Text>
              {points === 0 ? null : (
                <MonoText style={{ fontSize: 12, color: c.inkSoft }}>
                  {maskMoney(
                    formatMoney(Math.abs(row.amount), currency, { whole: true, locale }),
                    hideAmounts,
                    currency,
                  )}
                </MonoText>
              )}
            </View>
          </View>
        )
      })}
    </Card>
  )
}

const styles = StyleSheet.create({
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.sm,
  },
})
