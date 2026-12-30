import { EXPOSURE_FIELDS, type ExposureField } from '@portfolio/shared'
import { router } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useExposureQuery } from '@/hooks/useLedger'
import { counted, fill, useI18n } from '@/i18n'
import { formatWeight } from '@/lib/format'
import type { ExposureData } from '@/lib/types'
import { Card, Kicker, Note, Notice } from '@/ui/primitives'
import { Figure, useMoney } from '@/ui/returns'
import { SheetScreen } from '@/ui/SheetScreen'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from '@/ui/theme'

const PERCENT = 100

function Bar({
  label,
  value,
  data,
  faint = false,
}: {
  readonly label: string
  readonly value: number
  readonly data: ExposureData
  readonly faint?: boolean
}) {
  const c = useColors()
  const { locale } = useI18n()
  const money = useMoney()
  const text = { fontSize: 14, color: faint ? c.inkSoft : c.ink }
  return (
    <View accessible={true} style={{ gap: space.xs }}>
      <View style={styles.line}>
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text, { flex: 1 }]}>
          {label}
        </Text>
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[text, { fontWeight: '600' }]}>
          {formatWeight(value, data.total, locale)}
        </Text>
      </View>
      <View style={[styles.track, { backgroundColor: c.hairline }]}>
        <View
          style={{
            height: '100%',
            width: `${Math.min(PERCENT, (value / data.total) * PERCENT)}%`,
            backgroundColor: faint ? c.inkFaint : c.accent,
          }}
        />
      </View>
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 12, color: c.inkSoft }}>
        {money(value, data.currency)}
      </Text>
    </View>
  )
}

function Side({ field, data }: { readonly field: ExposureField; readonly data: ExposureData }) {
  const { t } = useI18n()
  const { parts, unknown } = data[field]
  return (
    <Card style={{ gap: space.md }}>
      <Kicker>{t.exposure.fields[field]}</Kicker>
      {parts.map(({ key, label, value }) => (
        <Bar key={key} label={label} value={value} data={data} />
      ))}
      {unknown > 0 ? (
        <Bar label={t.exposure.notKnown} value={unknown} data={data} faint={true} />
      ) : null}
    </Card>
  )
}

function Missing({ missing, currency }: ExposureData) {
  const { t } = useI18n()
  const money = useMoney()
  return missing.length === 0 ? null : (
    <Card style={{ gap: space.sm }}>
      <Kicker>{t.exposure.missing}</Kicker>
      <Note>{t.exposure.missingNote}</Note>
      {missing.map(({ id, name, value, lacks }) => {
        const [only] = lacks
        const gap = lacks.length > 1 || only === undefined ? 'both' : only
        return (
          <Pressable
            key={id}
            accessibilityRole="button"
            onPress={() => router.push(`/exposure-form?id=${id}`)}
            style={{ minHeight: TOUCH, justifyContent: 'center' }}
          >
            <Figure
              spoken={false}
              label={name}
              note={t.exposure.without[gap]}
              value={money(value, currency)}
            />
          </Pressable>
        )
      })}
    </Card>
  )
}

function Exposure({ data }: { readonly data: ExposureData }) {
  const { t } = useI18n()
  const money = useMoney()
  const { total, currency, unvalued } = data
  const left = unvalued === 0 ? '' : ` ${counted(t.exposure.unvalued, unvalued)}`
  if (total === 0) {
    return <Notice>{`${t.exposure.empty}${left}`}</Notice>
  }
  return (
    <>
      <Note>{`${fill(t.exposure.basis, { total: money(total, currency) })}${left}`}</Note>
      {EXPOSURE_FIELDS.map((field) => (
        <Side key={field} field={field} data={data} />
      ))}
      <Missing {...data} />
    </>
  )
}

export default function ExposureScreen() {
  const { t } = useI18n()
  return (
    <SheetScreen title={t.exposure.title} query={useExposureQuery()}>
      {(data) => <Exposure data={data} />}
    </SheetScreen>
  )
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'baseline', gap: space.md },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
})
