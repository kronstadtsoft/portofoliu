import type { ExpectedHolding, ExpectedIncome, ReceivedIncome } from '@portfolio/shared'
import { router } from 'expo-router'
import { type RefObject, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import { useActivityQuery } from '@/hooks/useLedger'
import { counted, fill, useI18n } from '@/i18n'
import { LABELS } from '@/i18n/labels'
import { choicesOf, type EntryFilter, isFiltered, NO_FILTER, narrowed } from '@/lib/activityFilter'
import { formatIsoMonth, formatNumber, formatQuantity } from '@/lib/format'
import type { ActivityData } from '@/lib/types'
import { DividendsCard } from '@/screens/DividendsCard'
import { ChoiceField } from '@/ui/ChoiceField'
import { EntryRow } from '@/ui/EntryRow'
import { Button, Card, Kicker, Note, Notice, SearchField, type ViewHandle } from '@/ui/primitives'
import { Figure, useMoney } from '@/ui/returns'
import { SheetScreen } from '@/ui/SheetScreen'
import { space, TOUCH } from '@/ui/theme'

/** How many entries each tap adds. A list of thousands at once would hold the screen up. */
const STEP = 50

/** A shorter list is read at a glance. */
const WORTH_FILTERING = 5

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

/** The words, the kind and the year that narrow the list. */
function Filters({
  data,
  filter,
  choosing,
  found,
  foundKey,
  onChoose,
  onChange,
}: {
  readonly data: ActivityData
  readonly filter: EntryFilter
  /** Whether the kinds and the years are open. */
  readonly choosing: boolean
  /** What the words find, kept above the keyboard with them. */
  readonly found: RefObject<ViewHandle | null>
  /** Changes with what is found, which can come after the last letter. */
  readonly foundKey: string
  readonly onChoose: () => void
  readonly onChange: (filter: EntryFilter) => void
}) {
  const { t, locale } = useI18n()
  const words = t.activity
  const { types, years } = choicesOf(data.entries)
  const common = { search: words.findYear, noMatch: words.noYear, more: '' }
  return (
    <View style={{ gap: space.md }}>
      <SearchField
        value={filter.query}
        onChangeText={(query) => onChange({ ...filter, query })}
        placeholder={words.find}
        keepWith={found}
        keepKey={foundKey}
      />
      {choosing ? (
        <>
          <ChoiceField
            {...common}
            label={words.kind}
            none={words.anyKind}
            value={filter.type}
            options={types.map((type) => ({
              value: type,
              label: LABELS[locale].transactionType[type],
              also: [],
            }))}
            onChange={(type) => onChange({ ...filter, type })}
          />
          <ChoiceField
            {...common}
            label={words.year}
            none={words.anyYear}
            value={filter.year}
            options={years.map((year) => ({ value: year, label: year, also: [] }))}
            onChange={(year) => onChange({ ...filter, year })}
          />
        </>
      ) : (
        <Button label={words.narrow} variant="quiet" onPress={onChoose} />
      )}
    </View>
  )
}

function Entries({
  data,
  names,
  filter,
  choosing,
  limit,
  complete,
  loading,
  failed,
  onChoose,
  onFilter,
  onMore,
}: {
  readonly data: ActivityData
  readonly names: Names
  readonly filter: EntryFilter
  readonly choosing: boolean
  readonly limit: number
  /** Whether `data` has every entry, and not only the latest. */
  readonly complete: boolean
  readonly loading: boolean
  readonly failed: boolean
  readonly onChoose: () => void
  readonly onFilter: (filter: EntryFilter) => void
  readonly onMore: () => void
}) {
  const { t } = useI18n()
  const words = t.activity
  const found = useRef<ViewHandle>(null)
  const filtered = isFiltered(filter)
  const matching = filtered ? narrowed(data, filter) : data.entries
  const shown = matching.slice(0, limit)
  const isMore = complete ? shown.length < matching.length : !filtered || failed
  return (
    <View style={{ gap: space.md }}>
      <Kicker>{words.all}</Kicker>
      {data.count < WORTH_FILTERING ? null : (
        <Filters
          data={data}
          filter={filter}
          choosing={choosing}
          found={found}
          foundKey={`${complete} ${matching.length}`}
          onChoose={onChoose}
          onChange={onFilter}
        />
      )}
      <View ref={found} collapsable={false} style={{ gap: space.md }}>
        {complete || failed || !(filtered || choosing) ? null : <Note>{words.searching}</Note>}
        {filtered ? (
          <>
            {complete ? <Note>{counted(words.found, matching.length)}</Note> : null}
            <Button label={words.clear} variant="quiet" onPress={() => onFilter(NO_FILTER)} />
          </>
        ) : null}
        {shown.length === 0 ? null : (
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
        )}
        {failed ? <Notice tone="alert">{words.moreFailed}</Notice> : null}
        {isMore ? (
          <Button label={words.more} variant="quiet" busy={loading} onPress={onMore} />
        ) : null}
      </View>
    </View>
  )
}

export default function ActivityScreen() {
  const { t } = useI18n()
  const [limit, setLimit] = useState(STEP)
  const [filter, setFilter] = useState(NO_FILTER)
  const [choosing, setChoosing] = useState(false)
  // The first screenful comes alone, and stays when the rest, read once asked for, does not come.
  const query = useActivityQuery(false)
  const wantsAll =
    limit > STEP ||
    ((choosing || isFiltered(filter)) &&
      (query.data?.entries.length ?? 0) < (query.data?.count ?? 0))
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
                filter={filter}
                choosing={choosing}
                limit={limit}
                complete={data.entries.length >= data.count}
                loading={all.isFetching}
                failed={moreFailed}
                onChoose={() => setChoosing(true)}
                onFilter={(next) => {
                  setFilter(next)
                  setLimit(STEP)
                }}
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
