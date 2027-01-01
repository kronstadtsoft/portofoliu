import type { LedgerTransaction } from '@portfolio/shared'
import { router } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { fill, useI18n } from '@/i18n'
import { LABELS } from '@/i18n/labels'
import { formatIsoDay, formatQuantity } from '@/lib/format'
import { useHideAmounts } from '@/lib/privacy'
import { MonoText } from './primitives'
import { useMoney } from './returns'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from './theme'

/** One recorded transaction, which opens to be corrected. */
export function EntryRow({
  entry,
  first,
  holding,
}: {
  readonly entry: LedgerTransaction
  readonly first: boolean
  /** The name of the holding, in a list of more than one. */
  readonly holding?: string
}) {
  const c = useColors()
  const { t, locale } = useI18n()
  const money = useMoney()
  const hidden = useHideAmounts()
  const { id, holdingId, quantity, notes } = entry
  const type = LABELS[locale].transactionType[entry.type]
  // Units times a public price would give the hidden amount away.
  const units =
    quantity === null || hidden
      ? ''
      : ` · ${t.transactions.quantity} ${formatQuantity(quantity, locale)}`
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={t.transactions.edit}
      onPress={() => router.push(`/transaction-form?holding=${holdingId}&id=${id}`)}
      style={({ pressed }) => [
        styles.entry,
        { borderTopColor: c.hairline, opacity: pressed ? 0.7 : 1 },
        first && styles.first,
      ]}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={{ fontSize: 15, fontWeight: '600', color: c.ink }}
        >
          {holding ?? type}
        </Text>
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 12, color: c.inkSoft }}>
          {`${holding === undefined ? '' : `${type} · `}${formatIsoDay(entry.day, locale)}${units}`}
        </Text>
        {notes === null ? null : (
          <Text
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            numberOfLines={2}
            style={{ fontSize: 12, color: c.inkSoft }}
          >
            {notes}
          </Text>
        )}
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <MonoText style={{ fontSize: 14 }}>{money(entry.amount, entry.currency)}</MonoText>
        {(entry.taxWithheld ?? null) === null ? null : (
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 12, color: c.inkSoft }}>
            {fill(t.transactions.taxOf, { amount: money(entry.taxWithheld ?? 0, entry.currency) })}
          </Text>
        )}
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  first: { borderTopWidth: 0 },
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: TOUCH,
    paddingVertical: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
})
