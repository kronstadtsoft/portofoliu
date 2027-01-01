import { type IndexReturn, type Performance, readFromFund } from '@portfolio/shared'
import { StyleSheet, Text, View } from 'react-native'
import { fill, useI18n } from '@/i18n'
import { formatMoney, formatSignedPct, rounded } from '@/lib/format'
import { maskMoney, useHideAmounts } from '@/lib/privacy'
import { Card, Kicker, MonoText, useSpoken } from './primitives'
import { MAX_FONT_SCALE, space, useColors } from './theme'

const CENTS = 2

/** Formats money as this screen shows it: in the member's language, or hidden. */
export function useMoney() {
  const { locale } = useI18n()
  const hidden = useHideAmounts()
  return (amount: number, currency: string, signed = false): string => {
    const sign = signed && !hidden && rounded(amount, CENTS) > 0 ? '+' : ''
    return `${sign}${maskMoney(formatMoney(amount, currency, { locale }), hidden, currency)}`
  }
}

export function Figure({
  label,
  value,
  note,
  color,
  first = false,
  spoken = true,
  says,
}: {
  readonly label: string
  readonly value: string
  readonly note?: string
  readonly color?: string
  /** Leaves out the line that parts it from a row above. */
  readonly first?: boolean
  /** False inside a button, which reads its whole content out itself. */
  readonly spoken?: boolean
  /** What a screen reader says for the row, where its parts in their order would mislead. */
  readonly says?: string
}) {
  const c = useColors()
  const spokenOf = useSpoken()
  return (
    <View
      accessible={spoken}
      accessibilityLabel={says}
      style={[styles.figure, { borderTopColor: c.hairline }, first && styles.first]}
    >
      <View style={{ flexShrink: 1, gap: 2 }}>
        <Text
          accessibilityLabel={spokenOf(label)}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={{ fontSize: 14, color: c.ink }}
        >
          {label}
        </Text>
        {note === undefined ? null : (
          <Text
            accessibilityLabel={spokenOf(note)}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={{ fontSize: 12, color: c.inkSoft }}
          >
            {note}
          </Text>
        )}
      </View>
      <MonoText style={{ fontSize: 14, textAlign: 'right', color: color ?? c.ink }}>
        {value}
      </MonoText>
    </View>
  )
}

/** The digits a rate is shown with. */
export const RATE_DIGITS = 1

/** The colour of an amount gained or lost, as it is rounded on screen. */
export function useTone() {
  const c = useColors()
  return (amount: number, digits = CENTS) => {
    const shown = rounded(amount, digits)
    return shown === 0 ? c.ink : shown > 0 ? c.up : c.down
  }
}

export function IndexCard({
  performance,
  indexes,
}: {
  readonly performance: Pick<Performance, 'currency' | 'yearly'>
  readonly indexes: readonly IndexReturn[]
}) {
  const c = useColors()
  const { t, locale } = useI18n()
  const money = useMoney()
  const funds = readFromFund(indexes)
  const words = t.transactions
  return (
    <Card style={{ gap: space.sm }}>
      <Kicker>{words.sameMoney}</Kicker>
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 12, color: c.inkSoft }}>
        {performance.yearly ? words.perYear : words.whole}
      </Text>
      {indexes.map(({ series, name, rate, total }) => (
        <Figure
          key={series}
          label={name}
          note={money(total, performance.currency, true)}
          value={rate === null ? '—' : formatSignedPct(rate, 1, locale)}
        />
      ))}
      <Text
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        style={{ fontSize: 12, lineHeight: 17, color: c.inkFaint }}
      >
        {funds.length === 0 ? '' : `${fill(words.fromFund, { names: funds.join(', ') })} `}
        {words.sameMoneyNote}
      </Text>
    </Card>
  )
}

const styles = StyleSheet.create({
  first: { borderTopWidth: 0 },
  figure: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.sm,
  },
})
