import type {
  AccountScope,
  PeriodRate,
  ReturnPeriodKey,
  ShownOverTime,
  TrendDay,
} from '@portfolio/shared'
import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Line, Path } from 'react-native-svg'
import { useReturnOverTimeQuery } from '@/hooks/useLedger'
import { counted, fill, useI18n } from '@/i18n'
import { formatIsoDay, formatSignedPct } from '@/lib/format'
import { Button, Card, Chip, Kicker, MonoText, Note } from './primitives'
import { Figure, RATE_DIGITS, useTone } from './returns'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from './theme'

const WIDTH = 320

const HEIGHT = 140

const PAD = 8

/** Two lines in percent from one start, both measured from the line at zero. */
function RateChart({
  trend,
  accessibilityLabel,
}: {
  readonly trend: readonly TrendDay[]
  readonly accessibilityLabel: string
}) {
  const c = useColors()
  const { locale } = useI18n()
  const last = trend.at(-1)
  const first = trend[0]
  if (trend.length < 2 || first === undefined || last === undefined) {
    return null
  }
  const start = Date.parse(first.day)
  const span = Date.parse(last.day) - start || 1
  const values = trend.flatMap(({ own, index }) => (index === null ? [own] : [own, index]))
  const low = Math.min(0, ...values)
  const high = Math.max(0, ...values)
  const x = (day: string): number => ((Date.parse(day) - start) / span) * WIDTH
  const y = (value: number): number =>
    HEIGHT - PAD - ((value - low) / (high - low || 1)) * (HEIGHT - PAD * 2)
  const line = (read: (point: TrendDay) => number | null): string => {
    let drawing = false
    return trend
      .map((point) => {
        const value = read(point)
        const step =
          value === null
            ? ''
            : `${drawing ? 'L' : 'M'} ${x(point.day).toFixed(1)} ${y(value).toFixed(1)}`
        drawing = value !== null
        return step
      })
      .join(' ')
  }
  const scale = (value: number) => (
    <MonoText style={{ fontSize: 11, color: c.inkFaint }}>
      {formatSignedPct(value, RATE_DIGITS, locale)}
    </MonoText>
  )
  return (
    <View
      accessible={true}
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      style={{ gap: 2 }}
    >
      {scale(high)}
      <Svg
        width="100%"
        height={HEIGHT}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
      >
        <Line x1={0} x2={WIDTH} y1={y(0)} y2={y(0)} stroke={c.hairline} strokeWidth={1} />
        <Path
          d={line(({ index }) => index)}
          stroke={c.inkFaint}
          strokeWidth={1.75}
          strokeDasharray="4 3"
          strokeLinejoin="round"
          fill="none"
        />
        <Path
          d={line(({ own }) => own)}
          stroke={c.accent}
          strokeWidth={2.2}
          strokeLinejoin="round"
          fill="none"
        />
      </Svg>
      {low < 0 ? scale(low) : null}
      <View style={styles.ends}>
        {[first.day, last.day].map((day) => (
          <Text
            key={day}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={{ fontSize: 11, color: c.inkFaint }}
          >
            {formatIsoDay(day, locale)}
          </Text>
        ))}
      </View>
    </View>
  )
}

/** What a line of the chart is called, beside a piece of it. */
function LineName({ name, dashed }: { readonly name: string; readonly dashed: boolean }) {
  const c = useColors()
  return (
    <View style={styles.lineName}>
      <Svg width={18} height={8}>
        <Line
          x1={0}
          x2={18}
          y1={4}
          y2={4}
          stroke={dashed ? c.inkFaint : c.accent}
          strokeWidth={2}
          {...(dashed ? { strokeDasharray: '4 3' } : {})}
        />
      </Svg>
      <Text
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        style={{ fontSize: 12, color: c.inkSoft, flexShrink: 1 }}
      >
        {name}
      </Text>
    </View>
  )
}

function Shown({
  shown,
  chosen,
  loading,
  yearlyAbove,
  onPeriod,
  onIndex,
}: {
  readonly shown: ShownOverTime
  /** What was tapped last, ahead of its figures. */
  readonly chosen: Pick<ShownOverTime, 'period'> & { readonly index: string | null }
  readonly loading: boolean
  readonly yearlyAbove: boolean
  readonly onPeriod: (period: ReturnPeriodKey) => void
  readonly onIndex: (index: string) => void
}) {
  const { t, locale } = useI18n()
  const tone = useTone()
  const words = t.wholeReturn.overTime
  if (shown.period === null) {
    return <Note>{words.none}</Note>
  }
  const index = shown.indexes.find(({ series }) => series === shown.index)?.name ?? null
  const { until } = shown
  const pct = (rate: number): string => formatSignedPct(rate, RATE_DIGITS, locale)
  const spelled = ({ total, perYear }: PeriodRate): string =>
    perYear === null ? pct(total) : `${pct(total)} (${fill(words.aYear, { rate: pct(perYear) })})`
  return (
    <>
      <View style={styles.chips}>
        {shown.periods.map(({ key }) => (
          <Chip
            key={key}
            label={words.periods[key]}
            accessibilityLabel={`${words.period}: ${words.periods[key]}`}
            selected={key === chosen.period}
            onPress={() => onPeriod(key)}
          />
        ))}
      </View>
      {shown.indexes.length < 2 ? null : (
        <View style={styles.chips}>
          <Note>{words.compare}</Note>
          {shown.indexes.map(({ series, name }) => (
            <Chip
              key={series}
              label={name}
              accessibilityLabel={`${words.compare} ${name}`}
              selected={series === chosen.index}
              onPress={() => onIndex(series)}
            />
          ))}
        </View>
      )}
      <View style={styles.chips}>
        <LineName name={words.own} dashed={false} />
        {index === null ? null : <LineName name={index} dashed={true} />}
      </View>
      {loading ? (
        <Note>{t.common.loading}</Note>
      ) : (
        <RateChart
          trend={shown.trend}
          accessibilityLabel={fill(words.chart, { period: words.periods[shown.period] })}
        />
      )}
      {shown.periods.map((period) => {
        const day = formatIsoDay(period.since, locale)
        const beside = period.indexes.find(({ series }) => series === shown.index)
        const days =
          until === null
            ? fill(words.since, { day })
            : fill(words.between, { day, until: formatIsoDay(until, locale) })
        return (
          <Figure
            key={period.key}
            label={words.periods[period.key]}
            says={[
              words.periods[period.key],
              `${words.own}: ${spelled(period)}`,
              ...(beside === undefined ? [] : [`${beside.name}: ${spelled(beside)}`]),
              days,
            ].join(', ')}
            note={[
              days,
              ...(period.perYear === null
                ? []
                : [fill(words.aYear, { rate: pct(period.perYear) })]),
              ...(beside === undefined ? [] : [`${beside.name}: ${spelled(beside)}`]),
            ].join('\n')}
            value={pct(period.total)}
            color={tone(period.total, RATE_DIGITS)}
          />
        )
      })}
      <Note>
        {[
          counted(words.basis, shown.holdings),
          ...(yearlyAbove ? [words.yearlyAbove] : []),
          words.dividends,
        ].join(' ')}
      </Note>
    </>
  )
}

function WithoutPrices({ rows }: { readonly rows: ShownOverTime['withoutPrices'] }) {
  const { t } = useI18n()
  const words = t.wholeReturn.overTime
  return rows.length === 0 ? null : (
    <>
      <Kicker>{counted(words.without, rows.length)}</Kicker>
      <Note>{counted(words.withoutNote, rows.length)}</Note>
      {rows.map(({ holdingId, name }) => (
        <Pressable
          key={holdingId}
          accessibilityRole="button"
          accessibilityLabel={name}
          onPress={() => router.push(`/holding-transactions?id=${holdingId}`)}
          style={styles.row}
        >
          <Figure spoken={false} label={name} value="›" />
        </Pressable>
      ))}
    </>
  )
}

/** How the investments did from day to day, whatever was paid in or taken out on the way. */
export function OverTimeCard({
  scope,
  yearlyAbove,
}: {
  /** One account, or all of them. */
  readonly scope: AccountScope | null
  /** The figure above this card is a money-weighted one. */
  readonly yearlyAbove: boolean
}) {
  const { t } = useI18n()
  const [period, setPeriod] = useState<ReturnPeriodKey>()
  const [index, setIndex] = useState<string>()
  const query = useReturnOverTimeQuery({
    ...(scope === null ? {} : { account: String(scope) }),
    ...(period === undefined ? {} : { period }),
    ...(index === undefined ? {} : { index }),
  })
  const latest = query.data?.overTime ?? null
  // Kept, so that a period that does not load leaves the one before it and the way back.
  const [kept, setKept] = useState<ShownOverTime | null>(null)
  if (latest !== null && latest !== kept) {
    setKept(latest)
  }
  const shown = latest ?? kept
  const failed = latest === null && !query.isPending
  return (
    <Card style={{ gap: space.sm }}>
      <Kicker>{t.wholeReturn.overTime.title}</Kicker>
      {query.isLoading && shown === null ? <Note>{t.common.loading}</Note> : null}
      {failed ? (
        <>
          <Note>
            {shown === null ? t.wholeReturn.overTime.failed : t.wholeReturn.overTime.notChanged}
          </Note>
          <Button
            label={t.common.retry}
            variant="quiet"
            busy={query.isFetching}
            onPress={() => void query.refetch()}
          />
        </>
      ) : null}
      {shown === null ? null : (
        <>
          <Shown
            shown={shown}
            chosen={
              failed ? shown : { period: period ?? shown.period, index: index ?? shown.index }
            }
            loading={query.isPlaceholderData}
            yearlyAbove={yearlyAbove}
            onPeriod={setPeriod}
            onIndex={setIndex}
          />
          <WithoutPrices rows={shown.withoutPrices} />
        </>
      )}
    </Card>
  )
}

const styles = StyleSheet.create({
  ends: { flexDirection: 'row', justifyContent: 'space-between' },
  lineName: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  row: { minHeight: TOUCH, justifyContent: 'center' },
})
