import {
  type AdditionAnswer,
  type AdditionProblem,
  CAN_ADD,
  FIND_SYMBOLS,
  type HistoryAddition,
  type HistoryAdditions,
  type HistoryAnswers,
  type HistoryImportAnswer,
  type HistoryOutlook,
  type HistoryReview,
  type HistoryReviewRow,
  HOLDING_KINDS,
  historyAnswersOf,
  historyCounts,
  historyFields,
  LIABILITY_KIND,
  nothingNewIn,
  offeredRows,
  TRADE_FIELDS,
} from '@portfolio/shared'
import * as Haptics from 'expo-haptics'
import { memo, useCallback, useMemo, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { counted, fill, useI18n } from '@/i18n'
import { LABELS } from '@/i18n/labels'
import { ApiError, type ImportFields } from '@/lib/api'
import { closeScreen } from '@/lib/closeScreen'
import { errorText } from '@/lib/errors'
import { formatIsoDay, formatQuantity, formatSignedPct } from '@/lib/format'
import { MASK, useHideAmounts } from '@/lib/privacy'
import { useSession } from '@/lib/session'
import { EditorScreen } from '@/ui/forms'
import {
  Choice,
  ColumnChoices,
  CurrencyChoice,
  Held,
  ImportEnd,
  ImportStart,
  importStyles,
  Label,
  ListingPart,
  MarkChoice,
  noticeText,
  SheetChoice,
  type SheetPick,
  SymbolSearchPart,
  Tick,
  useImportSteps,
  wantsSymbol,
} from '@/ui/listImport'
import { Button, Card, Field, Kicker, MonoText, Note, Notice } from '@/ui/primitives'
import { useMoney } from '@/ui/returns'
import { MAX_FONT_SCALE, space, useColors } from '@/ui/theme'

/** How many rows, and as many later ones with a problem, are drawn before the member asks for all. */
const FIRST_ROWS = 40

type Change = (next: Partial<HistoryAnswers>) => void

const ReadingPart = memo(function ReadingFields({
  review,
  columns: picked,
  startOpen,
  dayOrder,
  decimalMark,
  currency,
  change,
}: Pick<HistoryAnswers, 'columns' | 'currency' | 'dayOrder' | 'decimalMark'> & {
  readonly review: HistoryReview
  readonly startOpen: boolean
  readonly change: Change
}) {
  const { t } = useI18n()
  const words = t.history
  const [open, setOpen] = useState(startOpen)
  return (
    <>
      {review.dayOrder === null ? <Notice tone="warn">{words.pickOrder}</Notice> : null}
      {review.decimalMark === null ? <Notice tone="warn">{words.pickMark}</Notice> : null}
      {review.feesNotAdded.length === 0 ? null : (
        <Notice tone="warn">
          {fill(words.feesNotAdded, { columns: review.feesNotAdded.join(', ') })}
        </Notice>
      )}
      <Button
        label={open ? words.hideReading : words.showReading}
        variant="quiet"
        onPress={() => setOpen(!open)}
      />
      {open ? (
        <Card style={{ gap: space.md }}>
          <Kicker>{words.reading}</Kicker>
          <Choice
            label={words.dates}
            value={dayOrder}
            options={(['day-first', 'month-first'] as const).map((value) => ({
              value,
              label: words.order[value],
            }))}
            onChange={(order) => change({ dayOrder: order })}
          />
          <MarkChoice value={decimalMark} onChange={(mark) => change({ decimalMark: mark })} />
          <ColumnChoices
            fields={TRADE_FIELDS}
            labels={words.field}
            headers={review.headers}
            value={picked}
            onChange={(columns) => change({ columns })}
          />
          <CurrencyChoice value={currency} onChange={(code) => change({ currency: code })} />
          <Note>{words.totalNote}</Note>
        </Card>
      ) : null}
    </>
  )
})

function HoldingChoice({
  label,
  note,
  value,
  options,
  onChange,
}: {
  readonly label: string
  readonly note: string
  readonly value: number | null
  readonly options: readonly { readonly value: number | null; readonly label: string }[]
  readonly onChange: (value: number | null) => void
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const picked = options.find((option) => option.value === value)
  if (open) {
    return <Choice label={label} note={note} value={value} options={options} onChange={onChange} />
  }
  // A list can name fifty things and a member hold as many, too much to draw all at once.
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      <View style={{ flex: 1, gap: 2 }}>
        <Note>{`${label} · ${note}`}</Note>
        <Label>{picked?.label ?? t.history.leaveOut}</Label>
      </View>
      <Button
        label={t.history.change}
        accessibilityLabel={fill(t.history.changeFor, { label })}
        variant="quiet"
        compact={true}
        onPress={() => setOpen(true)}
      />
    </View>
  )
}

const HoldingsPart = memo(function HoldingsFields({
  review,
  holdings,
  change,
}: {
  readonly review: HistoryReview
  readonly holdings: HistoryAnswers['holdings']
  readonly change: Change
}) {
  const { t } = useI18n()
  const words = t.history
  const { instruments, choices, additions } = review
  if (instruments.length === 0) {
    return null
  }
  const offered = new Map((additions?.holdings ?? []).map((one) => [one.place, one]))
  const withoutOne = (place: number): string => {
    const one = offered.get(place)
    return one === undefined
      ? words.leaveOut
      : one.alike
        ? words.additions.pickOne
        : words.additions.notInLedger
  }
  const options = [
    ...choices.map(({ id, name, closed }) => ({
      value: id,
      label: closed ? fill(words.closed, { name }) : name,
    })),
  ]
  return (
    <Card style={{ gap: space.md }}>
      <Kicker>{words.holdings}</Kicker>
      {instruments.map(({ key, label, rows }, place) => (
        <HoldingChoice
          key={key}
          label={key === '' ? words.unnamed : label}
          note={counted(words.rowCount, rows)}
          value={holdings[key] ?? null}
          options={[{ value: null, label: withoutOne(place) }, ...options]}
          onChange={(picked) => change({ holdings: { ...holdings, [key]: picked } })}
        />
      ))}
      {instruments.every(
        ({ holdingId }, place) => holdingId !== null || offered.has(place),
      ) ? null : (
        <Note>{additions === undefined ? words.missing : words.additions.missing}</Note>
      )}
    </Card>
  )
})

/** Problems of a symbol or kind, which the two fields of a holding can solve. */
const TYPED_HERE: readonly AdditionProblem[] = ['symbol', 'needs-symbol', 'kind']

const NEW_KINDS = HOLDING_KINDS.filter((kind) => kind !== LIABILITY_KIND)

function AdditionRow({
  one,
  first,
  answer,
  onChange,
}: {
  readonly one: HistoryAddition
  readonly first: boolean
  readonly answer: AdditionAnswer
  readonly onChange: (next: Partial<AdditionAnswer>) => void
}) {
  const c = useColors()
  const { t, locale } = useI18n()
  const money = useMoney()
  const hidden = useHideAmounts()
  const words = t.history.additions
  const kinds = LABELS[locale].holdingKind
  const { label, name, quantity, cost, closedOn, alike, listing } = one
  const { symbol, kind, adding } = answer
  // What the server said stands only for what it was asked.
  const problem = adding && symbol === one.symbol && kind === one.kind ? one.problem : null
  const [open, setOpen] = useState(
    (one.problem !== null && TYPED_HERE.includes(one.problem)) || wantsSymbol(listing),
  )
  const held = [
    closedOn === null
      ? fill(words.holds, { quantity: hidden ? MASK : formatQuantity(quantity, locale) })
      : fill(words.sold, { day: formatIsoDay(closedOn, locale) }),
    ...(cost === null ? [] : [fill(words.cost, { cost: money(cost.amount, cost.currency) })]),
  ].join(' · ')
  const problemText = (found: AdditionProblem): string =>
    found === 'in-account' || found === 'needs-symbol'
      ? words[found]
      : t.holdingsImport.problem[found]
  return (
    <View
      style={[
        { borderTopColor: c.hairline, paddingBottom: open ? space.md : 0 },
        importStyles.line,
        first && importStyles.first,
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: adding }}
          onPress={() => {
            void Haptics.selectionAsync()
            onChange({ adding: !adding })
          }}
          style={[importStyles.row, importStyles.first, { flex: 1 }]}
        >
          <Tick state={adding ? 'on' : 'off'} />
          <View style={{ flex: 1, gap: 2 }}>
            <Label>{label}</Label>
            <Note>{[symbol === label ? '' : symbol, kinds[kind]].filter(Boolean).join(' · ')}</Note>
            <Note>{held}</Note>
            {open || !listing || !('found' in listing) || symbol !== one.symbol ? null : (
              <Note>{fill(t.history.search.listing, { listing: listing.found })}</Note>
            )}
            {problem === null ? null : (
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 12, color: c.down }}>
                {problemText(problem)}
              </Text>
            )}
            {alike && problem === null ? (
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{ fontSize: 12, color: c.flagInk }}
              >
                {words.alike}
              </Text>
            ) : null}
          </View>
        </Pressable>
        {open ? null : (
          <Button
            label={t.history.change}
            accessibilityLabel={fill(t.holdingsImport.changeFor, { name })}
            variant="quiet"
            compact={true}
            onPress={() => setOpen(true)}
          />
        )}
      </View>
      {open ? (
        <View style={{ gap: space.sm }}>
          <Field
            label={fill(t.holdingsImport.symbolOf, { name })}
            value={symbol}
            onChangeText={(next) => onChange({ symbol: next })}
            autoCapitalize="characters"
            autoCorrect={false}
          />
          <ListingPart
            listing={listing}
            name={name}
            symbol={symbol}
            read={one.symbol}
            onPick={(next) => onChange({ symbol: next })}
          />
          <Choice
            label={fill(t.holdingsImport.kindOf, { name })}
            value={kind}
            options={NEW_KINDS.map((value) => ({ value, label: kinds[value] }))}
            onChange={(next) => onChange({ kind: next })}
          />
        </View>
      ) : null}
    </View>
  )
}

/** What the list names and the ledger does not have, to be added with what its trades leave. */
function AdditionsPart({
  additions,
  account,
  answers,
  change,
  onFind,
}: {
  readonly additions: HistoryAdditions
  readonly account: number | null
  readonly answers: HistoryAnswers['additions']
  readonly change: Change
  readonly onFind: () => void
}) {
  const { t } = useI18n()
  const words = t.history.additions
  const { holdings, accounts, search } = additions
  if (holdings.length === 0) {
    return null
  }
  return (
    <>
      <Card style={{ gap: space.md, paddingBottom: space.sm }}>
        <Kicker>{words.title}</Kicker>
        <Note>{words.lede}</Note>
        <Choice<number | null>
          label={words.account}
          value={account}
          options={[
            ...accounts.map(({ id, name }) => ({ value: id, label: name })),
            { value: null, label: t.common.heldDirectly },
          ]}
          onChange={(next) => change({ account: next })}
        />
        <View>
          {holdings.map((one, index) => {
            const answer = answers[one.place] ?? one
            return (
              <AdditionRow
                key={one.place}
                one={one}
                first={index === 0}
                answer={answer}
                onChange={(next) => {
                  const { symbol, kind, adding } = { ...answer, ...next }
                  change({ additions: { ...answers, [one.place]: { symbol, kind, adding } } })
                }}
              />
            )
          })}
        </View>
      </Card>
      <SymbolSearchPart search={search} onFind={onFind} />
    </>
  )
}

function OutlookPart({ outlooks }: { readonly outlooks: readonly HistoryOutlook[] }) {
  const { t, locale } = useI18n()
  const words = t.history
  const said = ({ gap, rate, yearly }: HistoryOutlook) => {
    if (gap !== null) {
      return t.transactions.gap[gap]
    }
    return rate === null
      ? words.addsUp
      : fill(yearly ? words.addsUpYearly : words.addsUpRate, {
          rate: formatSignedPct(rate, 1, locale),
        })
  }
  return outlooks.length === 0 ? null : (
    <Card style={{ gap: space.sm }}>
      <Kicker>{words.after}</Kicker>
      {outlooks.map((outlook) => (
        <Note key={outlook.holdingId}>{`${outlook.name}: ${said(outlook)}`}</Note>
      ))}
    </Card>
  )
}

const TradeRow = memo(function TradeLine({
  row,
  first,
  leftOut,
  offered,
  onToggle,
}: {
  readonly row: HistoryReviewRow
  readonly first: boolean
  readonly leftOut: boolean
  /** Whether the row is the member's to tick. */
  readonly offered: boolean
  readonly onToggle: (at: number) => void
}) {
  const c = useColors()
  const { t, locale } = useI18n()
  const money = useMoney()
  const hidden = useHideAmounts()
  const { at, label, state, trade, failure, blocked } = row
  // Units times a public price would give the hidden amount away.
  const units =
    trade === null || trade.quantity === null || hidden
      ? []
      : [`${t.transactions.quantity} ${formatQuantity(trade.quantity, locale)}`]
  const title =
    trade === null
      ? fill(t.history.row, { n: String(at + 1) })
      : `${LABELS[locale].transactionType[trade.type]}, ${formatIsoDay(trade.day, locale)}`
  const shownState = offered ? (leftOut ? 'left-out' : 'new') : state
  return (
    <Pressable
      accessibilityRole={offered ? 'checkbox' : 'text'}
      accessibilityState={offered ? { checked: !leftOut } : {}}
      disabled={!offered}
      onPress={() => {
        void Haptics.selectionAsync()
        onToggle(at)
      }}
      style={[importStyles.row, { borderTopColor: c.hairline }, first && importStyles.first]}
    >
      <Tick state={offered ? (leftOut ? 'off' : 'on') : 'none'} />
      <View style={{ flex: 1, gap: 2 }}>
        <Label>{title}</Label>
        <Note>{[label, ...units].filter(Boolean).join(' · ')}</Note>
        <Text
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={{ fontSize: 12, color: failure === null ? c.inkSoft : c.down }}
        >
          {failure === null
            ? blocked && shownState === 'new'
              ? t.history.additions.blocked
              : t.history.state[shownState]
            : errorText(new ApiError(failure.message, 0, failure.code), t)}
        </Text>
      </View>
      {trade === null ? null : (
        <MonoText style={{ fontSize: 14, textAlign: 'right' }}>
          {money(trade.amount, trade.currency)}
        </MonoText>
      )}
    </Pressable>
  )
})

/** A row past the first ones that the member should not have to look for. */
const wantsNotice = ({ failure, state }: HistoryReviewRow): boolean =>
  failure !== null || !['new', 'recorded', 'left-out'].includes(state)

type Ticks = HistoryAnswers['leftOut']

function RowsPart({
  review,
  leftOut,
  change,
}: {
  readonly review: HistoryReview
  readonly leftOut: Ticks
  readonly change: (next: (before: Ticks) => Ticks) => void
}) {
  const { t } = useI18n()
  const [all, setAll] = useState(false)
  const { rows } = review
  const offered = useMemo(() => new Set(offeredRows(review).map(({ at }) => at)), [review])
  const later = rows.slice(FIRST_ROWS).filter(wantsNotice).slice(0, FIRST_ROWS)
  const shown = all ? rows : [...rows.slice(0, FIRST_ROWS), ...later]
  const toggle = useCallback(
    (at: number) =>
      change((before) =>
        before.includes(at) ? before.filter((one) => one !== at) : [...before, at],
      ),
    [change],
  )
  return (
    <Card style={{ paddingBottom: space.sm }}>
      <Kicker>{t.history.rows}</Kicker>
      {shown.map((row, index) => (
        <TradeRow
          key={row.at}
          row={row}
          first={index === 0}
          leftOut={leftOut.includes(row.at)}
          offered={offered.has(row.at)}
          onToggle={toggle}
        />
      ))}
      {shown.length === rows.length ? null : (
        <Button
          label={counted(t.history.showAll, rows.length - shown.length)}
          variant="quiet"
          onPress={() => setAll(true)}
        />
      )}
    </Card>
  )
}

const COUNTED = ['fresh', 'recorded', 'noHolding', 'unreadable', 'leftOut'] as const

const readingOf = ({ leftOut: _ticks, ...reading }: HistoryAnswers): string =>
  JSON.stringify([
    TRADE_FIELDS.map((field) => reading.columns[field] ?? null),
    reading.dayOrder,
    reading.decimalMark,
    reading.currency,
    Object.values(reading.holdings),
    reading.account,
    Object.values(reading.additions).map(({ symbol, kind, adding }) => [symbol, kind, adding]),
  ])

type Reviewed = Extract<HistoryImportAnswer, { state: 'review' }>

function ReviewStep({
  answer,
  busy,
  busyLabel,
  error,
  sheet,
  send,
  restart,
}: {
  readonly answer: Reviewed
  readonly busy: boolean
  readonly busyLabel: string
  readonly error: string | null
  readonly sheet: SheetPick | null
  readonly send: (fields: ImportFields) => void
  readonly restart: () => void
}) {
  const { t } = useI18n()
  const words = t.history
  const { review, notice } = answer
  const read = useMemo(() => historyAnswersOf(review), [review])
  const [answers, setAnswers] = useState(read)
  const change = useCallback<Change>((next) => setAnswers((now) => ({ ...now, ...next })), [])
  const changeTicks = useCallback(
    (next: (before: Ticks) => Ticks) =>
      setAnswers((now) => ({ ...now, leftOut: next(now.leftOut) })),
    [],
  )
  const changed = readingOf(answers) !== readingOf(read)
  // The figures after the import count the rows as they were ticked when the server read them.
  const sameTicks =
    answers.leftOut.length === read.leftOut.length &&
    answers.leftOut.every((at) => read.leftOut.includes(at))
  // Also when other rows cannot be saved: those say why themselves, and a new reading may help.
  const nothingToSave =
    !changed &&
    (nothingNewIn(review) ||
      (offeredRows(review).length === 0 && historyCounts(review.rows).recorded > 0))
  // One like a holding that is there starts without a tick, and is the member's to add.
  const nothingNew =
    nothingToSave && !review.additions?.holdings.some(({ alike, adding }) => alike && !adding)
  // A list without types can still be read, by the sign of its quantities.
  const unread = { date: true, type: review.rows.every(({ state }) => state === 'type') }
  const missing = (['date', 'type'] as const).filter(
    (field) => review.columns[field] === undefined && unread[field],
  )
  const unsure = review.dayOrder === null || review.decimalMark === null
  const counts = historyCounts(review.rows)
  const fresh = offeredRows(review).filter(({ at }) => !answers.leftOut.includes(at))
  const blocked = fresh.filter((row) => row.blocked === true).length
  const saves = fresh.length - blocked
  // A holding can be added by hand meanwhile, so a list that waits for one can be checked again.
  const checks = changed || (saves === 0 && blocked > 0)
  const check = () => send(historyFields(review, answers, 'check'))
  const { leftOut, holdings, columns, dayOrder, decimalMark, currency } = answers
  const ticked = {
    ...counts,
    fresh: saves,
    leftOut: offeredRows(review).length - fresh.length,
  }
  const summary = [
    ...(blocked === 0 ? [] : [counted(words.additions.blockedCount, blocked)]),
    ...COUNTED.filter((state) => ticked[state] > 0).map((state) =>
      counted(words.counts[state], ticked[state]),
    ),
  ].join(', ')
  return (
    <EditorScreen
      title={words.title}
      error={error}
      busy={busy}
      guard={{ unsaved: !nothingToSave, newer: null }}
      ready={checks || nothingToSave || saves > 0}
      onSave={
        checks
          ? check
          : nothingToSave
            ? closeScreen
            : () => send(historyFields(review, answers, 'save'))
      }
      saveLabel={checks ? words.again : nothingToSave ? t.common.done : counted(words.save, saves)}
      busyLabel={busyLabel}
      actions={<Button label={words.restart} variant="quiet" disabled={busy} onPress={restart} />}
    >
      {nothingNew ? (
        <Notice>{words.notice['import-recorded']}</Notice>
      ) : notice === null ? null : (
        <Notice tone="warn">{noticeText(notice, words.notice)}</Notice>
      )}
      {missing.length === 0 ? null : (
        <Notice tone="warn">
          {fill(words.notTrades, {
            missing: missing
              .map((field) => fill(words.quoted, { name: words.field[field] }))
              .join(` ${t.common.and} `),
          })}
        </Notice>
      )}
      <Held busy={busy}>
        <SheetChoice sheet={sheet} />
        <ReadingPart
          review={review}
          // Rows that only lack a holding were read well: the card below asks for it.
          startOpen={
            unsure || (offeredRows(review).length === 0 && !nothingNew && counts.noHolding === 0)
          }
          columns={columns}
          dayOrder={dayOrder}
          decimalMark={decimalMark}
          currency={currency}
          change={change}
        />
        <HoldingsPart review={review} holdings={holdings} change={change} />
        {review.additions === undefined ? null : (
          <AdditionsPart
            additions={review.additions}
            account={answers.account}
            answers={answers.additions}
            change={change}
            onFind={() => send(historyFields(review, answers, FIND_SYMBOLS))}
          />
        )}
        <RowsPart review={review} leftOut={leftOut} change={changeTicks} />
        {/* Below the rows, which would move under the finger as it goes. */}
        {changed || !sameTicks ? null : <OutlookPart outlooks={review.outlooks} />}
        <Note>{changed ? words.changed : `${summary}.`}</Note>
      </Held>
    </EditorScreen>
  )
}

export default function TransactionsImportScreen() {
  const { t, locale } = useI18n()
  const words = t.history
  const { api } = useSession()
  const { answer, sheet, step, send, restart, start, busyLabel } = useImportSteps<Reviewed>(
    (fields, file) => api.importHistory([...fields, [CAN_ADD, '1']], file, locale),
  )
  if (answer?.state === 'saved') {
    return (
      <ImportEnd title={words.title}>
        <Notice>{counted(words.saved, answer.count)}</Notice>
      </ImportEnd>
    )
  }
  return answer === null ? (
    <ImportStart words={words} {...start} />
  ) : (
    <ReviewStep
      key={step}
      answer={answer}
      busy={start.busy}
      busyLabel={busyLabel}
      error={start.error}
      sheet={sheet}
      send={send}
      restart={restart}
    />
  )
}
