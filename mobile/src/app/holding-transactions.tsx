import type { LedgerTransaction, Performance } from '@portfolio/shared'
import { router, useLocalSearchParams } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useHoldingTransactionsQuery, useInvalidateLedger } from '@/hooks/useLedger'
import { fill, useI18n } from '@/i18n'
import { LABELS } from '@/i18n/labels'
import { formatIsoDay, formatQuantity, formatSignedPct } from '@/lib/format'
import { useHideAmounts } from '@/lib/privacy'
import { useSession } from '@/lib/session'
import type { HoldingTransactionsData } from '@/lib/types'
import { DividendsCard } from '@/screens/DividendsCard'
import { splitLine } from '@/screens/SplitCard'
import { useWrite } from '@/ui/forms'
import { perRecord } from '@/ui/perRecord'
import { Button, Card, DisplayHeading, MonoText, Note, Notice } from '@/ui/primitives'
import { Figure, IndexCard, RATE_DIGITS, useMoney, useTone } from '@/ui/returns'
import { SheetScreen } from '@/ui/SheetScreen'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from '@/ui/theme'

function ReturnCard({ performance }: { readonly performance: Performance }) {
  const { t, locale } = useI18n()
  const money = useMoney()
  const { currency, rate, yearly, fees } = performance
  const words = t.transactions
  const day = formatIsoDay(performance.since, locale)
  const tone = useTone()
  const gained = (amount: number) => ({
    value: money(amount, currency, true),
    color: tone(amount),
  })
  return (
    <Card style={{ gap: space.sm, paddingTop: space.sm }}>
      <Figure
        first={true}
        label={yearly ? words.perYear : words.whole}
        note={fill(yearly ? words.perYearNote : words.wholeNote, { day })}
        value={rate === null ? '—' : formatSignedPct(rate, 1, locale)}
        color={tone(rate ?? 0, RATE_DIGITS)}
      />
      <Figure label={words.total} {...gained(performance.total)} />
      <Figure label={words.invested} value={money(performance.invested, currency)} />
      <Figure label={words.realised} note={words.notTax} {...gained(performance.realised)} />
      <Figure label={words.unrealised} {...gained(performance.unrealised)} />
      <Figure label={words.income} value={money(performance.income, currency)} />
      {fees === 0 ? null : <Figure label={words.fees} value={money(fees, currency)} />}
    </Card>
  )
}

function ReturnPart({ id, data }: { readonly id: number; readonly data: HoldingTransactionsData }) {
  const { t } = useI18n()
  const { api } = useSession()
  const invalidate = useInvalidateLedger()
  const money = useMoney()
  const { busy, error, run } = useWrite(data)
  const { read, value, currency, updatedAt, indexes = [] } = data
  if (read.ok) {
    const { performance } = read
    return (
      <>
        <ReturnCard performance={performance} />
        {indexes.length === 0 ? null : <IndexCard performance={performance} indexes={indexes} />}
      </>
    )
  }
  return (
    <>
      <Notice>{t.transactions.gap[read.gap]}</Notice>
      {error === null ? null : <Notice tone="alert">{error}</Notice>}
      {read.gap === 'outdated' && value !== null ? (
        <Button
          label={fill(t.transactions.confirmValue, {
            value: money(value.amount, value.currency ?? currency),
          })}
          variant="quiet"
          busy={busy}
          onPress={() =>
            void run(async () => {
              await api.confirmHoldingValue(id, updatedAt)
              await invalidate()
            })
          }
        />
      ) : null}
    </>
  )
}

function EntryRow({
  entry,
  first,
}: {
  readonly entry: LedgerTransaction
  readonly first: boolean
}) {
  const c = useColors()
  const { t, locale } = useI18n()
  const money = useMoney()
  const hidden = useHideAmounts()
  const { id, holdingId, quantity, notes } = entry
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
          {LABELS[locale].transactionType[entry.type]}
        </Text>
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 12, color: c.inkSoft }}>
          {`${formatIsoDay(entry.day, locale)}${units}`}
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
      <MonoText style={{ fontSize: 14, textAlign: 'right' }}>
        {money(entry.amount, entry.currency)}
      </MonoText>
    </Pressable>
  )
}

function Ledger({ id, data }: { readonly id: number; readonly data: HoldingTransactionsData }) {
  const c = useColors()
  const { t, locale } = useI18n()
  const { entries, count, splits = [] } = data
  return (
    <>
      <DisplayHeading title={data.name} />
      {count === 0 ? <Notice>{t.transactions.empty}</Notice> : <ReturnPart id={id} data={data} />}
      <DividendsCard dividends={data.dividends} />
      <Button
        label={t.transactions.record}
        onPress={() => router.push(`/transaction-form?holding=${id}`)}
      />
      {count === 0 ? null : (
        <Card style={{ paddingVertical: 0 }}>
          {entries.map((entry, index) => (
            <EntryRow key={entry.id} entry={entry} first={index === 0} />
          ))}
        </Card>
      )}
      {splits.length === 0 ? null : (
        <Note>
          {[...splits.map((split) => splitLine(split, t, locale)), t.splits.asRecorded].join(' ')}
        </Note>
      )}
      {entries.length === count ? null : (
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 13, color: c.inkSoft }}>
          {fill(t.transactions.latest, { shown: String(entries.length), count: String(count) })}
        </Text>
      )}
    </>
  )
}

export default perRecord(HoldingTransactionsScreen)

function HoldingTransactionsScreen() {
  const { t } = useI18n()
  const params = useLocalSearchParams<{ id?: string }>()
  const id = Number(params.id ?? 0)
  const query = useHoldingTransactionsQuery(id)
  return (
    <SheetScreen title={t.transactions.title} query={query}>
      {(data) => <Ledger id={id} data={data} />}
    </SheetScreen>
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
