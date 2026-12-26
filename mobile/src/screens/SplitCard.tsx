import { Text, View } from 'react-native'
import { useInvalidateLedger } from '@/hooks/useLedger'
import { counted, fill, useI18n } from '@/i18n'
import { formatIsoDay, formatQuantity } from '@/lib/format'
import { useHideAmounts } from '@/lib/privacy'
import { useSession } from '@/lib/session'
import type { PendingSplit } from '@/lib/types'
import { useWrite } from '@/ui/forms'
import { Button, Card, Notice } from '@/ui/primitives'
import { MAX_FONT_SCALE, space, useColors } from '@/ui/theme'

/** Asks what the recorded quantity counts. Only the member knows, so nothing changes before. */
export function SplitCard({ split }: { readonly split: PendingSplit }) {
  const c = useColors()
  const { t, locale } = useI18n()
  const { api } = useSession()
  const invalidate = useInvalidateLedger()
  const hidden = useHideAmounts()
  const { busy, error, run } = useWrite(split)
  const { name, symbol, splitAt, ratio, quantity, adjusted } = split
  const shares = Number((ratio >= 1 ? ratio : 1 / ratio).toFixed(6))
  const count = (value: number) => formatQuantity(value, locale)

  function answer(given: 'applied' | 'kept') {
    void run(async () => {
      await api.answerSplit(split, given)
      await invalidate()
    })
  }

  return (
    <Card style={{ gap: space.md, borderColor: c.flag }}>
      <Text
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        accessibilityRole="header"
        style={{ fontSize: 16, fontWeight: '600', color: c.ink }}
      >
        {fill(t.splits.title, { symbol })}
      </Text>
      <Text
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        style={{ fontSize: 14, lineHeight: 20, color: c.inkSoft }}
      >
        {fill(ratio >= 1 ? t.splits.forward : counted(t.splits.reverse, shares), {
          day: formatIsoDay(splitAt, locale),
          count: count(shares),
        })}{' '}
        {fill(t.splits.question, { name })}
      </Text>
      {error ? <Notice tone="alert">{error}</Notice> : null}
      <View style={{ gap: space.sm }}>
        <Button
          label={hidden ? t.splits.apply : fill(t.splits.applyTo, { quantity: count(adjusted) })}
          busy={busy}
          onPress={() => answer('applied')}
        />
        <Button
          label={hidden ? t.splits.keep : fill(t.splits.keepAt, { quantity: count(quantity) })}
          variant="quiet"
          disabled={busy}
          onPress={() => answer('kept')}
        />
      </View>
    </Card>
  )
}
