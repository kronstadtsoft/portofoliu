import type { UnrecordedDividend } from '@portfolio/shared'
import { router } from 'expo-router'
import { Text, View } from 'react-native'
import { useInvalidateLedger } from '@/hooks/useLedger'
import { fill, useI18n } from '@/i18n'
import { formatIsoDay, formatQuantity } from '@/lib/format'
import { useHideAmounts } from '@/lib/privacy'
import { useSession } from '@/lib/session'
import { useWrite } from '@/ui/forms'
import { Button, Card, Kicker, Note, Notice } from '@/ui/primitives'
import { useMoney } from '@/ui/returns'
import { MAX_FONT_SCALE, space, useColors } from '@/ui/theme'

/** What is known about a dividend, in one sentence. */
export function useDividendFacts() {
  const { t, locale } = useI18n()
  const money = useMoney()
  const hidden = useHideAmounts()
  return ({ day: at, units, perUnit, amount, currency }: UnrecordedDividend): string => {
    const day = formatIsoDay(at, locale)
    if (perUnit === null || units === null || amount === null) {
      return fill(t.dividends.unknown, { day })
    }
    // Units times a public dividend would give the hidden amount away.
    return hidden
      ? fill(t.dividends.day, { day })
      : fill(t.dividends.facts, {
          day,
          units: formatQuantity(units, locale),
          perUnit: formatQuantity(perUnit, locale),
          currency,
          amount: money(amount, currency),
        })
  }
}

function DividendRow({ dividend }: { readonly dividend: UnrecordedDividend }) {
  const c = useColors()
  const { t } = useI18n()
  const { api } = useSession()
  const invalidate = useInvalidateLedger()
  const facts = useDividendFacts()
  const { busy, error, run } = useWrite(dividend)
  const { holdingId, name, day } = dividend
  return (
    <View style={{ gap: space.sm }}>
      <Text
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        style={{ fontSize: 15, fontWeight: '600', color: c.ink }}
      >
        {name}
      </Text>
      <Note>{facts(dividend)}</Note>
      {error === null ? null : <Notice tone="alert">{error}</Notice>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button
          label={t.dividends.record}
          accessibilityLabel={fill(t.dividends.recordNamed, { name })}
          compact={true}
          disabled={busy}
          onPress={() => router.push(`/transaction-form?holding=${holdingId}&dividend=${day}`)}
        />
        <Button
          label={t.dividends.skip}
          accessibilityLabel={fill(t.dividends.skipNamed, { name })}
          variant="quiet"
          compact={true}
          busy={busy}
          onPress={() =>
            void run(async () => {
              await api.skipDividend(dividend)
              await invalidate()
            })
          }
        />
      </View>
    </View>
  )
}

/** Dividends that probably arrived. Nothing is recorded before the member says so. */
export function DividendsCard({
  dividends = [],
}: {
  readonly dividends?: readonly UnrecordedDividend[] | undefined
}) {
  const { t } = useI18n()
  return dividends.length === 0 ? null : (
    <Card style={{ gap: space.lg }}>
      <Kicker>{t.dividends.title}</Kicker>
      {dividends.map((dividend) => (
        <DividendRow key={`${dividend.holdingId}:${dividend.day}`} dividend={dividend} />
      ))}
    </Card>
  )
}
