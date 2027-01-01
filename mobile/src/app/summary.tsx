import { firedText, SUMMARY_PERIODS, type SummaryPeriod } from '@portfolio/shared'
import { useQueryClient } from '@tanstack/react-query'
import { router } from 'expo-router'
import { type ReactNode, useState } from 'react'
import { Pressable } from 'react-native'
import { useSummaryQuery } from '@/hooks/useLedger'
import { counted, fill, useI18n } from '@/i18n'
import { formatIsoDay, formatSignedPct, formatStamp } from '@/lib/format'
import type { SummaryData, SummaryMover } from '@/lib/types'
import { ChipWrap } from '@/ui/forms'
import { Button, Card, Chip, Kicker, Note, Notice } from '@/ui/primitives'
import { Figure, useMoney, useTone } from '@/ui/returns'
import { SheetScreen } from '@/ui/SheetScreen'
import { space, TOUCH } from '@/ui/theme'

const ROW = { minHeight: TOUCH, justifyContent: 'center' } as const

type Change = Exclude<SummaryData['change'], string | null>

function ChangeCard({ change, currency }: { readonly change: Change; readonly currency: string }) {
  const { t, locale } = useI18n()
  const money = useMoney()
  const tone = useTone()
  const words = t.summary
  const { from, to, changePct, market, traded, revalued, since, until, leftOut } = change
  const whole = to - from
  return (
    <Card style={{ gap: space.sm, paddingTop: space.sm }}>
      <Figure
        first={true}
        label={words.change}
        {...(changePct === null ? {} : { note: formatSignedPct(changePct, 2, locale) })}
        value={money(whole, currency, true)}
        color={tone(whole)}
      />
      <Figure
        label={words.start}
        note={formatIsoDay(since, locale)}
        value={money(from, currency)}
      />
      <Figure label={words.end} note={formatIsoDay(until, locale)} value={money(to, currency)} />
      <Figure
        label={words.market}
        note={words.marketNote}
        value={money(market, currency, true)}
        color={tone(market)}
      />
      <Figure label={words.traded} note={words.tradedNote} value={money(traded, currency, true)} />
      <Figure
        label={words.revalued}
        note={words.revaluedNote}
        value={money(revalued, currency, true)}
      />
      {leftOut.length === 0 ? null : (
        <Note>{fill(words.leftOut, { names: leftOut.join(', ') })}</Note>
      )}
    </Card>
  )
}

function MoverFigure({
  mover: { name, amount, changePct, exists },
  currency,
}: {
  readonly mover: SummaryMover
  readonly currency: string
}) {
  const { locale } = useI18n()
  const money = useMoney()
  const tone = useTone()
  return (
    <Figure
      spoken={!exists}
      label={name}
      note={formatSignedPct(changePct, 2, locale)}
      value={money(amount, currency, true)}
      color={tone(amount)}
    />
  )
}

function Movers({
  title,
  rows,
  currency,
}: {
  readonly title: string
  readonly rows: readonly SummaryMover[]
  readonly currency: string
}) {
  return rows.length === 0 ? null : (
    <Card style={{ gap: space.sm }}>
      <Kicker>{title}</Kicker>
      {rows.map((mover) =>
        mover.exists ? (
          <Pressable
            key={mover.holdingId}
            accessibilityRole="button"
            onPress={() => router.push(`/holding-transactions?id=${mover.holdingId}`)}
            style={ROW}
          >
            <MoverFigure mover={mover} currency={currency} />
          </Pressable>
        ) : (
          <MoverFigure key={mover.holdingId} mover={mover} currency={currency} />
        ),
      )}
    </Card>
  )
}

function Recorded({ data }: { readonly data: SummaryData }) {
  const { t } = useI18n()
  const money = useMoney()
  const words = t.summary
  if (data.recorded === null) {
    return <Unread title={words.recorded} />
  }
  const { bought, sold, income, fees, unconverted } = data.recorded
  const trades = [
    ...(bought === 0 ? [] : [counted(words.purchases, bought)]),
    ...(sold === 0 ? [] : [counted(words.sales, sold)]),
  ].join(', ')
  const quiet = trades === '' && income === 0 && fees === 0 && unconverted === 0
  return (
    <Card style={{ gap: space.sm }}>
      <Kicker>{words.recorded}</Kicker>
      {quiet ? <Note>{words.nothingRecorded}</Note> : null}
      {trades === '' ? null : <Figure label={words.trades} value={trades} />}
      {income === 0 ? null : <Figure label={words.income} value={money(income, data.currency)} />}
      {fees === 0 ? null : <Figure label={words.fees} value={money(fees, data.currency)} />}
      {income === 0 && fees === 0 ? null : <Note>{words.ratesOfToday}</Note>}
      {unconverted === 0 ? null : <Note>{counted(words.unconverted, unconverted)}</Note>}
    </Card>
  )
}

function Unread({ title }: { readonly title: string }) {
  const { t } = useI18n()
  return (
    <Card style={{ gap: space.sm }}>
      <Kicker>{title}</Kicker>
      <Note>{t.summary.unread}</Note>
    </Card>
  )
}

/** A row that opens something, read out without its arrow. */
function LinkRow({
  label,
  note,
  onPress,
}: {
  readonly label: string
  readonly note?: string
  readonly onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={note === undefined ? label : `${label}, ${note}`}
      onPress={onPress}
      style={ROW}
    >
      <Figure spoken={false} label={label} {...(note === undefined ? {} : { note })} value="›" />
    </Pressable>
  )
}

/** A short list of things, each of which opens when it has somewhere to go. */
function Listed<Row extends { readonly id: number }>({
  title,
  list,
  empty,
  children,
}: {
  readonly title: string
  readonly list: { readonly rows: readonly Row[]; readonly more: number } | null
  /** Said when there is nothing. Without it the card is left out. */
  readonly empty?: string
  readonly children: (row: Row) => ReactNode
}) {
  const { t } = useI18n()
  if (list === null) {
    return <Unread title={title} />
  }
  if (list.rows.length === 0 && empty === undefined) {
    return null
  }
  return (
    <Card style={{ gap: space.sm }}>
      <Kicker>{title}</Kicker>
      {list.rows.length === 0 ? <Note>{empty ?? ''}</Note> : null}
      {list.rows.map(children)}
      {list.more === 0 ? null : <Note>{fill(t.summary.more, { n: String(list.more) })}</Note>}
    </Card>
  )
}

function Summary({ data }: { readonly data: SummaryData }) {
  const { t, locale } = useI18n()
  const words = t.summary
  const { change, currency } = data
  const moved = typeof change === 'string' ? null : change
  return (
    <>
      <Note>
        {fill(words.between, {
          first: formatIsoDay(data.first, locale),
          last: formatIsoDay(data.last, locale),
        })}
      </Note>
      {moved === null ? (
        <Notice>{change === null ? words.unread : fill(words.noStart, { currency })}</Notice>
      ) : (
        <>
          <ChangeCard change={moved} currency={currency} />
          <Movers title={words.up} rows={moved.up} currency={currency} />
          <Movers title={words.down} rows={moved.down} currency={currency} />
        </>
      )}
      <Recorded data={data} />
      {data.eventsUntil === null ? null : (
        <Listed
          title={fill(words.ahead, { day: formatIsoDay(data.eventsUntil, locale) })}
          list={data.events}
          empty={words.nothingAhead}
        >
          {({ id, title, iso }) => (
            <LinkRow
              key={id}
              label={title}
              {...(iso === undefined ? {} : { note: formatIsoDay(iso, locale) })}
              onPress={() => router.push(`/event-form?id=${id}`)}
            />
          )}
        </Listed>
      )}
      <Listed title={words.alerts} list={data.alerts}>
        {({ id, message, firedAt }) => (
          <Figure
            key={id}
            label={firedText(message, locale)}
            {...(firedAt === null ? {} : { note: formatStamp(firedAt, data.timeZone, locale) })}
            value=""
          />
        )}
      </Listed>
      <Listed title={words.notes} list={data.notes}>
        {({ id, company }) => (
          <LinkRow key={id} label={company} onPress={() => router.push(`/research/${id}`)} />
        )}
      </Listed>
    </>
  )
}

export default function SummaryScreen() {
  const { t } = useI18n()
  const words = t.summary
  const [period, setPeriod] = useState<SummaryPeriod>('7d')
  const queryClient = useQueryClient()
  const query = useSummaryQuery(period)
  // Kept, so that a period that does not load leaves the one before it and the way back.
  const [kept, setKept] = useState<SummaryData>()
  if (query.data !== undefined && query.data !== kept) {
    setKept(query.data)
  }
  const shown = query.data ?? kept
  const failed = query.data === undefined && !query.isPending
  return (
    <SheetScreen
      title={words.title}
      query={{ ...query, data: shown } as typeof query}
      onRefresh={() => queryClient.invalidateQueries({ queryKey: ['summary'] })}
    >
      {(data) =>
        data.empty ? (
          <Notice>{words.empty}</Notice>
        ) : (
          <>
            <ChipWrap>
              {SUMMARY_PERIODS.map((key) => (
                <Chip
                  key={key}
                  label={words.periods[key]}
                  accessibilityLabel={`${words.period}: ${words.periods[key]}`}
                  selected={key === (failed ? data.period : period)}
                  onPress={() => setPeriod(key)}
                />
              ))}
            </ChipWrap>
            {failed ? (
              <>
                <Note>{t.wholeReturn.overTime.notChanged}</Note>
                <Button
                  label={t.common.retry}
                  variant="quiet"
                  busy={query.isFetching}
                  onPress={() => void query.refetch()}
                />
              </>
            ) : null}
            {query.isPending ? <Note>{t.common.loading}</Note> : <Summary data={data} />}
          </>
        )
      }
    </SheetScreen>
  )
}
