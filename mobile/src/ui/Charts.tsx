import { useId } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg'
import { useI18n } from '@/i18n'
import { formatMoney, formatWeight, type LocaleCode } from '@/lib/format'
import { maskMoney, spokenMask } from '@/lib/privacy'
import { MonoText } from './primitives'
import { MAX_FONT_SCALE, space, useColors } from './theme'

export interface DonutSlice {
  readonly key: string
  readonly label: string
  readonly color: string
  readonly value: number
}

export function DonutChart({
  slices,
  size = 136,
  strokeWidth = 18,
}: {
  readonly slices: readonly DonutSlice[]
  readonly size?: number
  readonly strokeWidth?: number
}) {
  const c = useColors()
  const total = slices.reduce((sum, s) => sum + s.value, 0)
  const r = (size - strokeWidth) / 2
  const cx = size / 2
  const cy = size / 2
  const circumference = 2 * Math.PI * r

  let offset = 0
  return (
    <View
      accessibilityElementsHidden={true}
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
    >
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Circle cx={cx} cy={cy} r={r} stroke={c.hairline} strokeWidth={strokeWidth} fill="none" />
        {total > 0
          ? slices.map((slice) => {
              const frac = slice.value / total
              const dash = Math.max(0, frac * circumference - (slices.length > 1 ? 2 : 0))
              const currentOffset = offset
              offset += frac * circumference
              return (
                <Circle
                  key={slice.key}
                  cx={cx}
                  cy={cy}
                  r={r}
                  stroke={slice.color}
                  strokeWidth={strokeWidth}
                  strokeDasharray={`${dash} ${circumference}`}
                  strokeDashoffset={-currentOffset}
                  strokeLinecap="butt"
                  fill="none"
                  rotation={-90}
                  origin={`${cx}, ${cy}`}
                />
              )
            })
          : null}
      </Svg>
    </View>
  )
}

export function DonutLegend({
  slices,
  grossAssets,
  currency,
  locale,
  hideAmounts = false,
}: {
  readonly slices: readonly DonutSlice[]
  readonly grossAssets: number
  readonly currency: string
  readonly locale: LocaleCode
  readonly hideAmounts?: boolean
}) {
  const c = useColors()
  const { t } = useI18n()
  return (
    <View style={{ gap: 8, flex: 1 }}>
      {slices.map((slice) => {
        const displayMoney = maskMoney(
          formatMoney(slice.value, currency, { whole: true, locale }),
          hideAmounts,
          currency,
        )
        return (
          <View
            key={slice.key}
            accessible={true}
            accessibilityLabel={`${slice.label}: ${spokenMask(displayMoney, t.dashboard.amountHidden)}, ${formatWeight(slice.value, grossAssets, locale)}`}
            style={styles.legendRow}
          >
            <View style={styles.legendLeft}>
              <View style={[styles.dot, { backgroundColor: slice.color }]} />
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{ fontSize: 13, color: c.ink, flexShrink: 1 }}
              >
                {slice.label}
              </Text>
            </View>
            <View style={styles.legendRight}>
              <MonoText style={{ fontSize: 13, color: c.ink }}>{displayMoney}</MonoText>
              <MonoText
                style={{ fontSize: 12, color: c.inkFaint, minWidth: 44, textAlign: 'right' }}
              >
                {formatWeight(slice.value, grossAssets, locale)}
              </MonoText>
            </View>
          </View>
        )
      })}
    </View>
  )
}

export function TrendChart({
  points,
  accessibilityLabel,
  height = 120,
}: {
  readonly points: readonly { readonly date: string; readonly value: number }[]
  readonly accessibilityLabel: string
  readonly height?: number
}) {
  const c = useColors()
  const gradId = useId()
  if (points.length < 2) {
    return null
  }
  const width = 320
  const padX = 4
  const padY = 10
  const times = points.map((p) => Date.parse(p.date))
  const minT = Math.min(...times)
  const maxT = Math.max(...times)
  const spanT = Math.max(1, maxT - minT)
  const values = points.map((p) => p.value)
  const minV = Math.min(...values)
  const maxV = Math.max(...values)
  const spanV = Math.max(1, maxV - minV)

  const coords = points.map((p, idx) => {
    const t = times[idx] ?? minT
    const x = padX + ((t - minT) / spanT) * (width - padX * 2)
    const y = padY + (1 - (p.value - minV) / spanV) * (height - padY * 2)
    return { x, y }
  })

  const linePath = coords
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ')
  const last = coords.at(-1)
  const first = coords[0]
  const areaPath =
    first && last
      ? `${linePath} L ${last.x.toFixed(1)} ${height} L ${first.x.toFixed(1)} ${height} Z`
      : ''

  return (
    <View accessible={true} accessibilityRole="image" accessibilityLabel={accessibilityLabel}>
      <Svg
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
      >
        <Defs>
          <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={c.accent} stopOpacity="0.2" />
            <Stop offset="1" stopColor={c.accent} stopOpacity="0.01" />
          </LinearGradient>
        </Defs>
        {areaPath ? <Path d={areaPath} fill={`url(#${gradId})`} /> : null}
        <Path d={linePath} stroke={c.accent} strokeWidth={2.2} fill="none" strokeLinejoin="round" />
      </Svg>
    </View>
  )
}

export function MarginGauge({
  price,
  value,
  currency,
  priceLabel = 'Price',
  valueLabel,
  locale,
}: {
  readonly price: number
  readonly value: number
  readonly currency: string
  readonly priceLabel?: string
  readonly valueLabel: string
  readonly locale: LocaleCode
}) {
  const c = useColors()
  const max = (Math.max(price, value) || 1) * 1.1
  const pricePct = Math.min(100, Math.max(2, (price / max) * 100))
  const valuePct = Math.min(100, Math.max(2, (value / max) * 100))
  const discounted = price <= value

  return (
    <View style={{ gap: space.sm }}>
      <View style={[styles.barTrack, { backgroundColor: c.paper, borderColor: c.hairline }]}>
        <View
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: `${valuePct}%`,
            backgroundColor: c.accentWash,
            borderRightWidth: 2,
            borderRightColor: c.accent,
          }}
        />
        <View
          style={{
            position: 'absolute',
            left: `${Math.min(96, pricePct)}%`,
            top: -3,
            width: 4,
            height: 18,
            borderRadius: 2,
            backgroundColor: discounted ? c.up : c.down,
          }}
        />
      </View>
      <View style={styles.barLegend}>
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 12, color: c.inkSoft }}>
          {priceLabel}{' '}
          <MonoText style={{ fontSize: 12, color: c.ink }}>
            {formatMoney(price, currency, { price: true, locale })}
          </MonoText>
        </Text>
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 12, color: c.inkSoft }}>
          {valueLabel}{' '}
          <MonoText style={{ fontSize: 12, color: c.accent }}>
            {formatMoney(value, currency, { price: true, locale })}
          </MonoText>
        </Text>
      </View>
    </View>
  )
}

export function BuyZoneBar({
  low,
  high,
  price,
  currency,
  locale,
}: {
  readonly low: number | null
  readonly high: number | null
  readonly price: number | null
  readonly currency: string
  readonly locale: LocaleCode
}) {
  const c = useColors()
  const values = [low, high, price].filter((v): v is number => v !== null && v > 0)
  if (values.length === 0) {
    return null
  }
  const minBound = Math.min(...values) * 0.85
  const maxBound = Math.max(...values) * 1.15
  const span = maxBound - minBound
  const pct = (v: number) => Math.min(100, Math.max(0, ((v - minBound) / span) * 100))

  const zoneLeft = low === null ? 0 : pct(low)
  const zoneRight = high === null ? 100 : pct(high)
  const pricePos = price === null ? null : pct(price)
  const inside =
    price !== null && (low === null || price >= low) && (high === null || price <= high)

  return (
    <View style={{ gap: space.sm }}>
      <View style={[styles.barTrack, { backgroundColor: c.paper, borderColor: c.hairline }]}>
        <View
          style={{
            position: 'absolute',
            left: `${zoneLeft}%`,
            width: `${Math.max(4, zoneRight - zoneLeft)}%`,
            top: 0,
            bottom: 0,
            backgroundColor: c.upWash,
            borderLeftWidth: low === null ? 0 : 2,
            borderRightWidth: high === null ? 0 : 2,
            borderColor: c.up,
          }}
        />
        {pricePos === null ? null : (
          <View
            style={{
              position: 'absolute',
              left: `${Math.min(96, pricePos)}%`,
              top: -3,
              width: 4,
              height: 18,
              borderRadius: 2,
              backgroundColor: inside ? c.up : c.ink,
            }}
          />
        )}
      </View>
      <View style={styles.barLegend}>
        <MonoText style={{ fontSize: 12, color: c.inkSoft }}>
          {low === null ? '—' : formatMoney(low, currency, { price: true, locale })}
        </MonoText>
        <MonoText style={{ fontSize: 12, color: c.inkSoft }}>
          {high === null ? '—' : formatMoney(high, currency, { price: true, locale })}
        </MonoText>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    // At the largest text a figure goes under its name, which then stays whole.
    flexWrap: 'wrap',
    columnGap: space.sm,
  },
  legendLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    flexGrow: 1,
    flexShrink: 1,
  },
  legendRight: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 999,
  },
  barTrack: {
    height: 12,
    borderRadius: 6,
    borderWidth: 1,
    position: 'relative',
  },
  barLegend: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: space.sm,
  },
})
