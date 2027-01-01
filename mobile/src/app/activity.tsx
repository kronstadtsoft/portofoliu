import type { ExpectedHolding, ExpectedIncome, ReceivedIncome } from '@portfolio/shared'
import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { useActivityQuery } from '@/hooks/useLedger'
import { counted, fill, useI18n } from '@/i18n'
import { formatIsoMonth, formatNumber, formatQuantity } from '@/lib/format'
import type { ActivityData } from '@/lib/types'
import { DividendsCard } from '@/screens/DividendsCard'
import { EntryRow } from '@/ui/EntryRow'
import { Button, Card, Kicker, Note, Notice } from '@/ui/primitives'
import { Figure, useMoney } from '@/ui/returns'
import { SheetScreen } from '@/ui/SheetScreen'
import { space, TOUCH } from '@/ui/theme'

/** How many entries each tap adds. A list of thousands at once would hold the screen up. */
const STEP = 50

type Names = ReadonlyMap<number, string>

/** A row that opens the transactions of its holding. */
function HoldingRow({
  id,
  name,
  note,
  value = '›',
}: {
  readonly id: number
  readonly name: string
  readonly note?: string
  readonly value?: string
}) {
  return (
    <Pressable
      accessibilityRole="button"
      {...(value === '›' ? { accessibilityLabel: name } : {})}
      onPress={() => router.push(`/holding-transactions?id=${id}`)}
      style={{ minHeight: TOUCH, justifyContent: 'center' }}
    >
      <Figure spoken={false} label={name} value={value} {...(note === undefined ? {} : { note })} />
    </Pressable>
  )
}

function Received({
  income,
  names,
  currency,
}: {
  readonly income: ReceivedIncome
  readonly names: Names
  readonly currency: string
}) {
  const { t } = useI18n()
  const money = useMoney()
  const words = t.activity
  const { lastYear, byYear, byHolding, unconverted } = income
  return (
    <Card style={{ gap: space.sm }}>
      <Figure first={true} label={words.received} value={money(lastYear, currency)} />
      <Note>
        {[
          words.receivedNote,
          ...(unconverted === 0 ? [] : [counted(words.unconverted, unconverted)]),
        ].join(' ')}
      </Note>
      <Kicker>{words.byYear}</Kicker>
      {byYear.map(({ year, amount, tax }) => (
        <Figure
          key={year}
          label={year}
          value={money(amount, currency)}
          {...(tax ? { note: fill(t.transactions.taxOf, { amount: money(tax, currency) }) } : {})}
        />
      ))}
      {byHolding.length === 0 ? null : <Kicker>{words.byHolding}</Kicker>}
      {byHolding.map(({ holdingId, amount }) => (
        <HoldingRow
          key={holdingId}
          id={holdingId}
          name={names.get(holdingId) ?? '—'}
          value={money(amount, currency)}
        />
      ))}
    </Card>
  )
}

/** An estimate from the past. It says so beside the figure, since it looks like a promise. */
function Expected({ expected }: { readonly expected: ExpectedIncome }) {
  const { t, locale } = useI18n()
  const money = useMoney()
  const words = t.activity
  const { currency, total, holdings, months, unknown } = expected
  if (holdings.length + unknown.length === 0) {
    return null
  }
  const pct = (value: number): string => `${formatNumber(value, 1, locale)}%`
  const yields = ({
    yieldPct,
    yieldOnCostPct,
  }: Pick<ExpectedIncome, 'yieldPct' | 'yieldOnCostPct'>): readonly string[] =>
    yieldPct === null
      ? []
      : [
          yieldOnCostPct === null
            ? fill(words.yieldNow, { now: pct(yieldPct) })
            : fill(words.yields, { now: pct(yieldPct), cost: pct(yieldOnCostPct) }),
        ]
  const basis = ({ payments, perUnit, currency: paidIn }: ExpectedHolding): string =>
    payments === null || perUnit === null
      ? words.recorded
      : fill(counted(words.payments, payments), {
          perUnit: `${formatQuantity(perUnit, locale)} ${paidIn ?? ''}`.trim(),
        })
  return (
    <Card style={{ gap: space.sm }}>
      {holdings.length === 0 ? (
        <>
          <Kicker>{words.expected}</Kicker>
          <Note>{words.nothing}</Note>
        </>
      ) : (
        <>
          <Figure
            first={true}
            label={words.expected}
            value={money(total, currency)}
            {...(holdings.length === 1 ? {} : { note: yields(expected).join('') })}
          />
          <Note>{words.expectedNote}</Note>
          {holdings.map((row) => (
            <HoldingRow
              key={row.holdingId}
              id={row.holdingId}
              name={row.name}
              note={[basis(row), ...yields(row)].join('\n')}
              value={money(row.amount, currency)}
            />
          ))}
          <Kicker>{words.byMonth}</Kicker>
          <Note>{words.byMonthNote}</Note>
          {months
            .filter(({ amount }) => amount > 0)
            .map(({ month, amount }) => (
              <Figure
                key={month}
                label={formatIsoMonth(month, locale)}
                value={money(amount, currency)}
              />
            ))}
        </>
      )}
      {unknown.length === 0 ? null : (
        <>
          <Kicker>{counted(words.unknown, unknown.length)}</Kicker>
          <Note>{counted(words.unknownNote, unknown.length)}</Note>
          {unknown.map(({ holdingId, name }) => (
            <HoldingRow key={holdingId} id={holdingId} name={name} />
          ))}
        </>
      )}
    </Card>
  )
}

function Entries({
  data,
  names,
  limit,
  loading,
  failed,
  onMore,
}: {
  readonly data: ActivityData
  readonly names: Names
  readonly limit: number
  readonly loading: boolean
  readonly failed: boolean
  readonly onMore: () => void
}) {
  const { t } = useI18n()
  const shown = data.entries.slice(0, limit)
  return (
    <View style={{ gap: space.md }}>
      <Kicker>{t.activity.all}</Kicker>
      <Card style={{ paddingVertical: 0 }}>
        {shown.map((entry, index) => (
          <EntryRow
            key={entry.id}
            entry={entry}
            first={index === 0}
            holding={names.get(entry.holdingId) ?? '—'}
          />
        ))}
      </Card>
      {failed ? <Notice tone="alert">{t.activity.moreFailed}</Notice> : null}
      {shown.length >= data.count ? null : (
        <Button label={t.activity.more} variant="quiet" busy={loading} onPress={onMore} />
      )}
    </View>
  )
}

export default function ActivityScreen() {
  const { t } = useI18n()
  const [limit, setLimit] = useState(STEP)
  // The first screenful comes alone, and stays when the rest, read once asked for, does not come.
  const query = useActivityQuery(false)
  const wantsAll = limit > STEP
  const all = useActivityQuery(true, wantsAll)
  const moreFailed = wantsAll && all.isError && all.data === undefined
  return (
    <SheetScreen
      title={t.activity.title}
      query={query}
      onRefresh={() => Promise.all([query.refetch(), ...(wantsAll ? [all.refetch()] : [])])}
    >
      {(first) => {
        const data = (wantsAll ? all.data : undefined) ?? first
        const names = new Map(data.names)
        return (
          <>
            {data.count === 0 ? <Notice>{t.activity.empty}</Notice> : null}
            <DividendsCard dividends={data.dividends} />
            {data.income === null ? null : (
              <Received income={data.income} names={names} currency={data.baseCurrency} />
            )}
            {data.expected === null ? null : <Expected expected={data.expected} />}
            {data.count === 0 ? null : (
              <Entries
                data={data}
                names={names}
                limit={limit}
                loading={all.isFetching}
                failed={moreFailed}
                onMore={() => {
                  if (moreFailed) {
                    void all.refetch()
                  } else {
                    setLimit(limit + STEP)
                  }
                }}
              />
            )}
            <Button
              label={t.history.open}
              variant="quiet"
              onPress={() => router.push('/transactions-import')}
            />
          </>
        )
      }}
    </SheetScreen>
  )
}
