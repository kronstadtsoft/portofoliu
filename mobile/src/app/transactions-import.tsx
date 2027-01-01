import {
  CURRENCY_CODES,
  type HistoryAnswers,
  type HistoryImportAnswer,
  type HistoryNotice,
  type HistoryOutlook,
  type HistoryReview,
  type HistoryReviewRow,
  historyAnswersOf,
  historyCounts,
  historyFields,
  MAX_WORKBOOK_BYTES,
  nothingNewIn,
  offeredRows,
  TRADE_FIELDS,
} from '@portfolio/shared'
import * as DocumentPicker from 'expo-document-picker'
import * as Haptics from 'expo-haptics'
import { router } from 'expo-router'
import { memo, useCallback, useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { isDemo } from '@/demo/backend'
import { useInvalidateLedger } from '@/hooks/useLedger'
import { counted, fill, useI18n } from '@/i18n'
import { LABELS } from '@/i18n/labels'
import { ApiError, type PickedFile } from '@/lib/api'
import { errorText } from '@/lib/errors'
import { formatIsoDay, formatQuantity, formatSignedPct } from '@/lib/format'
import { useHideAmounts } from '@/lib/privacy'
import { useSession } from '@/lib/session'
import { ChipWrap, EditorScreen, useWrite } from '@/ui/forms'
import { Button, Card, Chip, Field, Kicker, MonoText, Note, Notice } from '@/ui/primitives'
import { useMoney } from '@/ui/returns'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from '@/ui/theme'

/** How many rows, and as many later ones with a problem, are drawn before the member asks for all. */
const FIRST_ROWS = 40

type Change = (next: Partial<HistoryAnswers>) => void

function Label({ children }: { readonly children: string }) {
  const c = useColors()
  return (
    <Text
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      style={{ fontSize: 15, fontWeight: '600', color: c.ink }}
    >
      {children}
    </Text>
  )
}

function Choice<Value extends string | number | null>({
  label,
  note,
  value,
  options,
  onChange,
}: {
  readonly label: string
  readonly note?: string
  readonly value: Value
  readonly options: readonly { readonly value: Value; readonly label: string }[]
  readonly onChange: (value: Value) => void
}) {
  return (
    <View style={{ gap: space.xs }}>
      <Note>{note === undefined ? label : `${label} · ${note}`}</Note>
      <ChipWrap>
        {options.map((option) => (
          <Chip
            key={String(option.value)}
            label={option.label}
            accessibilityLabel={`${label}: ${option.label}`}
            selected={option.value === value}
            onPress={() => onChange(option.value)}
          />
        ))}
      </ChipWrap>
    </View>
  )
}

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
  const columns = [
    { value: null, label: words.notListed },
    ...review.headers.map((label, value) => ({ value, label })),
  ]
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
          <Choice
            label={words.numbers}
            value={decimalMark}
            options={[
              { value: ',', label: '1.234,56' },
              { value: '.', label: '1,234.56' },
            ]}
            onChange={(mark) => change({ decimalMark: mark })}
          />
          {TRADE_FIELDS.map((field) => (
            <Choice
              key={field}
              label={words.field[field]}
              value={picked[field] ?? null}
              options={columns}
              onChange={(column) => {
                const { [field]: _before, ...others } = picked
                change({ columns: column === null ? others : { ...others, [field]: column } })
              }}
            />
          ))}
          <Choice
            label={words.fallback}
            value={currency}
            options={CURRENCY_CODES.map((code) => ({ value: code, label: code }))}
            onChange={(code) => change({ currency: code })}
          />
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
  const { instruments, choices } = review
  if (instruments.length === 0) {
    return null
  }
  const options = [
    { value: null, label: words.leaveOut },
    ...choices.map(({ id, name, closed }) => ({
      value: id,
      label: closed ? fill(words.closed, { name }) : name,
    })),
  ]
  return (
    <Card style={{ gap: space.md }}>
      <Kicker>{words.holdings}</Kicker>
      {instruments.map(({ key, label, rows }) => (
        <HoldingChoice
          key={key}
          label={key === '' ? words.unnamed : label}
          note={counted(words.rowCount, rows)}
          value={holdings[key] ?? null}
          options={options}
          onChange={(picked) => change({ holdings: { ...holdings, [key]: picked } })}
        />
      ))}
      {instruments.every(({ holdingId }) => holdingId !== null) ? null : (
        <Note>{words.missing}</Note>
      )}
    </Card>
  )
})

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
  const { at, label, state, trade, failure } = row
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
      style={[styles.row, { borderTopColor: c.hairline }, first && styles.first]}
    >
      <Text
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        importantForAccessibility="no"
        accessibilityElementsHidden={true}
        style={{ width: 20, fontSize: 17, color: leftOut ? c.inkFaint : c.accent }}
      >
        {offered ? (leftOut ? '○' : '✓') : ''}
      </Text>
      <View style={{ flex: 1, gap: 2 }}>
        <Label>{title}</Label>
        <Note>{[label, ...units].filter(Boolean).join(' · ')}</Note>
        <Text
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={{ fontSize: 12, color: failure === null ? c.inkSoft : c.down }}
        >
          {failure === null
            ? t.history.state[shownState]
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
  ])

function noticeText(notice: HistoryNotice, words: Record<HistoryNotice['code'], string>): string {
  return notice.code === 'partly-saved'
    ? fill(words[notice.code], { saved: String(notice.saved), of: String(notice.of) })
    : words[notice.code]
}

function ReviewStep({
  answer,
  busy,
  error,
  send,
  restart,
}: {
  readonly answer: Extract<HistoryImportAnswer, { state: 'review' }>
  readonly busy: boolean
  readonly error: string | null
  readonly send: (fields: readonly (readonly [string, string])[]) => void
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
  const nothingNew = !changed && nothingNewIn(review)
  const unsure = review.dayOrder === null || review.decimalMark === null
  const saves = offeredRows(review).filter(({ at }) => !answers.leftOut.includes(at)).length
  const check = () => send(historyFields(review, answers, 'check'))
  const { leftOut, holdings, columns, dayOrder, decimalMark, currency } = answers
  const ticked = {
    ...historyCounts(review.rows),
    fresh: saves,
    leftOut: offeredRows(review).length - saves,
  }
  const summary = COUNTED.filter((state) => ticked[state] > 0)
    .map((state) => counted(words.counts[state], ticked[state]))
    .join(', ')
  return (
    <EditorScreen
      title={words.title}
      error={error}
      busy={busy}
      ready={changed || nothingNew || saves > 0}
      onSave={
        changed
          ? check
          : nothingNew
            ? () => router.back()
            : () => send(historyFields(review, answers, 'save'))
      }
      saveLabel={changed ? words.again : nothingNew ? t.common.done : counted(words.save, saves)}
      {...(changed ? { busyLabel: words.checking } : {})}
      actions={<Button label={words.restart} variant="quiet" disabled={busy} onPress={restart} />}
    >
      {nothingNew ? (
        <Notice>{words.notice['import-recorded']}</Notice>
      ) : notice === null ? null : (
        <Notice tone="warn">{noticeText(notice, words.notice)}</Notice>
      )}
      <ReadingPart
        review={review}
        startOpen={unsure || (offeredRows(review).length === 0 && !nothingNew)}
        columns={columns}
        dayOrder={dayOrder}
        decimalMark={decimalMark}
        currency={currency}
        change={change}
      />
      <HoldingsPart review={review} holdings={holdings} change={change} />
      <RowsPart review={review} leftOut={leftOut} change={changeTicks} />
      {/* Below the rows, which would move under the finger as it goes. */}
      {changed || !sameTicks ? null : <OutlookPart outlooks={review.outlooks} />}
      <Note>{changed ? words.changed : `${summary}.`}</Note>
    </EditorScreen>
  )
}

export default function TransactionsImportScreen() {
  const { t } = useI18n()
  const words = t.history
  const { api, session } = useSession()
  const invalidate = useInvalidateLedger()
  const [text, setText] = useState('')
  const [answer, setAnswer] = useState<HistoryImportAnswer | null>(null)
  // Each answer starts the review again, so that every choice stands as the list was read.
  const [step, setStep] = useState(0)
  const { busy, error, run, refuse, clear } = useWrite({ text })

  const send = (
    fields: readonly (readonly [string, string])[],
    file: PickedFile | null = null,
  ): Promise<void> => {
    const saving = fields.some(([name, value]) => name === 'intent' && value === 'save')
    return run(
      async () => {
        const next = await api.importHistory(fields, file)
        setAnswer(next)
        setStep((before) => before + 1)
        const saved =
          next.state === 'saved' || (next.notice?.code === 'partly-saved' && next.notice.saved > 0)
        if (saved) {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        }
        // Also after a save that found nothing new: an earlier one may have lost its answer.
        if (saving) {
          void invalidate()
        }
      },
      { writes: saving },
    )
  }

  async function pick() {
    let picked: DocumentPicker.DocumentPickerResult
    try {
      // Android names a CSV file in many ways, so any file can be chosen and the server judges it.
      picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true })
    } catch {
      refuse(t.common.failures['file-unreadable'])
      return
    }
    const asset = picked.canceled ? undefined : picked.assets[0]
    if (asset === undefined) {
      return
    }
    if ((asset.size ?? 0) > MAX_WORKBOOK_BYTES) {
      refuse(t.common.failures['import-too-large'])
      return
    }
    await send([['intent', 'check']], {
      uri: asset.uri,
      name: asset.name,
      mimeType: asset.mimeType ?? 'text/csv',
    })
  }

  if (answer?.state === 'saved') {
    return (
      <EditorScreen
        title={words.title}
        error={null}
        busy={false}
        onSave={() => router.back()}
        saveLabel={t.common.done}
      >
        <Notice>{counted(words.saved, answer.count)}</Notice>
      </EditorScreen>
    )
  }
  if (answer !== null) {
    return (
      <ReviewStep
        key={step}
        answer={answer}
        busy={busy}
        error={error}
        send={(fields) => void send(fields)}
        restart={() => {
          clear()
          setAnswer(null)
        }}
      />
    )
  }
  if (session !== null && isDemo(session.origin)) {
    return (
      <EditorScreen
        title={words.title}
        error={null}
        busy={false}
        onSave={() => router.back()}
        saveLabel={t.common.done}
      >
        <Note>{words.lede}</Note>
        <Notice>{t.common.failures['import-sample']}</Notice>
      </EditorScreen>
    )
  }
  return (
    <EditorScreen
      title={words.title}
      error={error}
      busy={busy}
      ready={text.trim() !== ''}
      onSave={() =>
        void send([
          ['intent', 'check'],
          ['text', text],
        ])
      }
      saveLabel={words.check}
      busyLabel={words.checking}
    >
      <Note>{words.lede}</Note>
      <Button label={words.pick} variant="quiet" disabled={busy} onPress={() => void pick()} />
      <Field
        label={words.paste}
        hint={words.pasteHint}
        value={text}
        onChangeText={setText}
        multiline={true}
        autoCapitalize="none"
        autoCorrect={false}
        style={{ maxHeight: 220 }}
      />
    </EditorScreen>
  )
}

const styles = StyleSheet.create({
  first: { borderTopWidth: 0 },
  row: {
    minHeight: TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
})
