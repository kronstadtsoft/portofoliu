import type { IndexReturn, LedgerTransaction, Performance } from '@portfolio/shared'
import { router, useLocalSearchParams } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useHoldingTransactionsQuery, useInvalidateLedger } from '@/hooks/useLedger'
import { fill, useI18n } from '@/i18n'
import { LABELS } from '@/i18n/labels'
import { formatIsoDay, formatMoney, formatQuantity, formatSignedPct, rounded } from '@/lib/format'
import { maskMoney, useHideAmounts } from '@/lib/privacy'
import { useSession } from '@/lib/session'
import type { HoldingTransactionsData } from '@/lib/types'
import { useWrite } from '@/ui/forms'
import { Button, Card, DisplayHeading, Kicker, MonoText, Notice } from '@/ui/primitives'
import { SheetScreen } from '@/ui/SheetScreen'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from '@/ui/theme'

const CENTS = 2

/** Formats money as this screen shows it: in the member's language, or hidden. */
function useMoney() {
  const { locale } = useI18n()
  const hidden = useHideAmounts()
  return (amount: number, currency: string, signed = false): string => {
    const sign = signed && !hidden && rounded(amount, CENTS) > 0 ? '+' : ''
    return `${sign}${maskMoney(formatMoney(amount, currency, { locale }), hidden, currency)}`
  }
}

function Figure({
  label,
  value,
  note,
  color,
}: {
  readonly label: string
  readonly value: string
  readonly note?: string
  readonly color?: string
}) {
  const c = useColors()
  return (
    <View accessible={true} style={[styles.figure, { borderTopColor: c.hairline }]}>
      <View style={{ flexShrink: 1, gap: 2 }}>
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 14, color: c.ink }}>
          {label}
        </Text>
        {note === undefined ? null : (
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 12, color: c.inkSoft }}>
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

function ReturnCard({ performance }: { readonly performance: Performance }) {
  const c = useColors()
  const { t, locale } = useI18n()
  const money = useMoney()
  const { currency, rate, yearly, fees } = performance
  const words = t.transactions
  const day = formatIsoDay(performance.since, locale)
  const tone = (amount: number) => {
    const shown = rounded(amount, CENTS)
    return shown === 0 ? c.ink : shown > 0 ? c.up : c.down
  }
  const gained = (amount: number) => ({
    value: money(amount, currency, true),
    color: tone(amount),
  })
  return (
    <Card style={{ gap: space.sm, paddingTop: space.sm }}>
      <Figure
        label={yearly ? words.perYear : words.whole}
        note={fill(yearly ? words.perYearNote : words.wholeNote, { day })}
        value={rate === null ? '—' : formatSignedPct(rate, 1, locale)}
        color={tone(rate ?? 0)}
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

function IndexCard({
  performance,
  indexes,
}: {
  readonly performance: Performance
  readonly indexes: readonly IndexReturn[]
}) {
  const c = useColors()
  const { t, locale } = useI18n()
  const money = useMoney()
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
        {words.sameMoneyNote}
      </Text>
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

function EntryRow({ entry }: { readonly entry: LedgerTransaction }) {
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
  const { t } = useI18n()
  const { entries, count } = data
  return (
    <>
      <DisplayHeading title={data.name} />
      {count === 0 ? <Notice>{t.transactions.empty}</Notice> : <ReturnPart id={id} data={data} />}
      <Button
        label={t.transactions.record}
        onPress={() => router.push(`/transaction-form?holding=${id}`)}
      />
      {count === 0 ? null : (
        <Card style={{ paddingVertical: 0 }}>
          {entries.map((entry) => (
            <EntryRow key={entry.id} entry={entry} />
          ))}
        </Card>
      )}
      {entries.length === count ? null : (
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 13, color: c.inkSoft }}>
          {fill(t.transactions.latest, { shown: String(entries.length), count: String(count) })}
        </Text>
      )}
    </>
  )
}

export default function HoldingTransactionsScreen() {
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
  figure: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.sm,
  },
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: TOUCH,
    paddingVertical: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
})
