import {
  CURRENCY_CODES,
  type HistoryAnswers,
  type HistoryImportAnswer,
  type HistoryNotice,
  type HistoryOutlook,
  type HistoryReview,
  type HistoryReviewRow,
  historyAnswersOf,
  historyFields,
  MAX_LIST_BYTES,
  offeredRows,
  TRADE_FIELDS,
} from '@portfolio/shared'
import * as DocumentPicker from 'expo-document-picker'
import * as Haptics from 'expo-haptics'
import { router } from 'expo-router'
import { type ReactNode, useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useInvalidateLedger } from '@/hooks/useLedger'
import { counted, fill, useI18n } from '@/i18n'
import { LABELS } from '@/i18n/labels'
import { ApiError, type PickedFile } from '@/lib/api'
import { formatIsoDay, formatQuantity, formatSignedPct } from '@/lib/format'
import { useHideAmounts } from '@/lib/privacy'
import { useSession } from '@/lib/session'
import { ChipRow, EditorScreen, useWrite } from '@/ui/forms'
import { Button, Card, Chip, Field, Kicker, MonoText, Notice } from '@/ui/primitives'
import { useMoney } from '@/ui/returns'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from '@/ui/theme'

/** How many rows are drawn before the member asks for the rest. */
const FIRST_ROWS = 40

type Change = (next: Partial<HistoryAnswers>) => void

function Note({ children }: { readonly children: ReactNode }) {
  const c = useColors()
  return (
    <Text
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      style={{ fontSize: 13, lineHeight: 19, color: c.inkSoft }}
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
      <ChipRow>
        {options.map((option) => (
          <Chip
            key={String(option.value)}
            label={option.label}
            accessibilityLabel={`${label}: ${option.label}`}
            selected={option.value === value}
            onPress={() => onChange(option.value)}
          />
        ))}
      </ChipRow>
    </View>
  )
}

function ReadingPart({
  review,
  answers,
  change,
}: {
  readonly review: HistoryReview
  readonly answers: HistoryAnswers
  readonly change: Change
}) {
  const { t } = useI18n()
  const words = t.history
  const unsure = review.dayOrder === null || review.decimalMark === null
  const [open, setOpen] = useState(unsure || offeredRows(review).length === 0)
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
            value={answers.dayOrder}
            options={(['day-first', 'month-first'] as const).map((value) => ({
              value,
              label: words.order[value],
            }))}
            onChange={(dayOrder) => change({ dayOrder })}
          />
          <Choice
            label={words.numbers}
            value={answers.decimalMark}
            options={[
              { value: ',', label: '1.234,56' },
              { value: '.', label: '1,234.56' },
            ]}
            onChange={(decimalMark) => change({ decimalMark })}
          />
          {TRADE_FIELDS.map((field) => (
            <Choice
              key={field}
              label={words.field[field]}
              value={answers.columns[field] ?? null}
              options={columns}
              onChange={(column) => {
                const { [field]: _before, ...others } = answers.columns
                change({ columns: column === null ? others : { ...others, [field]: column } })
              }}
            />
          ))}
          <Choice
            label={words.fallback}
            value={answers.currency}
            options={CURRENCY_CODES.map((code) => ({ value: code, label: code }))}
            onChange={(currency) => change({ currency })}
          />
          <Note>{words.totalNote}</Note>
        </Card>
      ) : null}
    </>
  )
}

function HoldingsPart({
  review,
  answers,
  change,
}: {
  readonly review: HistoryReview
  readonly answers: HistoryAnswers
  readonly change: Change
}) {
  const { t } = useI18n()
  const words = t.history
  const { instruments, choices } = review
  if (instruments.length === 0) {
    return null
  }
  const optionOf = ({ id, name, closed }: HistoryReview['choices'][number]) => ({
    value: id,
    label: closed ? fill(words.closed, { name }) : name,
  })
  return (
    <Card style={{ gap: space.md }}>
      <Kicker>{words.holdings}</Kicker>
      {instruments.map(({ key, label, rows, holdingId }) => (
        <Choice
          key={key}
          label={key === '' ? words.unnamed : label}
          note={counted(words.rowCount, rows)}
          value={answers.holdings[key] ?? null}
          // The one it was read as comes first, since the row scrolls and would hide it.
          options={[
            ...choices.filter(({ id }) => id === holdingId).map(optionOf),
            { value: null, label: words.leaveOut },
            ...choices.filter(({ id }) => id !== holdingId).map(optionOf),
          ]}
          onChange={(picked) => change({ holdings: { ...answers.holdings, [key]: picked } })}
        />
      ))}
      {instruments.every(({ holdingId }) => holdingId !== null) ? null : (
        <Note>{words.missing}</Note>
      )}
    </Card>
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

function TradeRow({
  row,
  leftOut,
  onToggle,
}: {
  readonly row: HistoryReviewRow
  readonly leftOut: boolean
  /** Missing for a row that is not the member's to tick. */
  readonly onToggle: (() => void) | null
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
  const shownState = onToggle === null ? state : leftOut ? 'left-out' : 'new'
  return (
    <Pressable
      accessibilityRole={onToggle === null ? 'text' : 'checkbox'}
      accessibilityState={onToggle === null ? {} : { checked: !leftOut }}
      disabled={onToggle === null}
      onPress={() => {
        void Haptics.selectionAsync()
        onToggle?.()
      }}
      style={[styles.row, { borderTopColor: c.hairline }]}
    >
      <Text
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        importantForAccessibility="no"
        accessibilityElementsHidden={true}
        style={{ width: 20, fontSize: 17, color: leftOut ? c.inkFaint : c.accent }}
      >
        {onToggle === null ? '' : leftOut ? '○' : '✓'}
      </Text>
      <View style={{ flex: 1, gap: 2 }}>
        <Text
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={{ fontSize: 15, fontWeight: '600', color: c.ink }}
        >
          {title}
        </Text>
        <Note>{[label, ...units].filter(Boolean).join(' · ')}</Note>
        <Text
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={{ fontSize: 12, color: failure === null ? c.inkSoft : c.down }}
        >
          {failure ?? t.history.state[shownState]}
        </Text>
      </View>
      {trade === null ? null : (
        <MonoText style={{ fontSize: 14, textAlign: 'right' }}>
          {money(trade.amount, trade.currency)}
        </MonoText>
      )}
    </Pressable>
  )
}

function RowsPart({
  review,
  answers,
  change,
}: {
  readonly review: HistoryReview
  readonly answers: HistoryAnswers
  readonly change: Change
}) {
  const { t } = useI18n()
  const [all, setAll] = useState(false)
  const { rows } = review
  const { leftOut } = answers
  const offered = useMemo(() => new Set(offeredRows(review).map(({ at }) => at)), [review])
  const hiddenRows = all ? 0 : Math.max(0, rows.length - FIRST_ROWS)
  return (
    <Card style={{ paddingBottom: space.sm }}>
      <Kicker>{t.history.rows}</Kicker>
      {rows.slice(0, rows.length - hiddenRows).map((row) => {
        const out = leftOut.includes(row.at)
        return (
          <TradeRow
            key={row.at}
            row={row}
            leftOut={out}
            onToggle={
              offered.has(row.at)
                ? () =>
                    change({
                      leftOut: out ? leftOut.filter((at) => at !== row.at) : [...leftOut, row.at],
                    })
                : null
            }
          />
        )
      })}
      {hiddenRows === 0 ? null : (
        <Button
          label={counted(t.history.showAll, hiddenRows)}
          variant="quiet"
          onPress={() => setAll(true)}
        />
      )}
    </Card>
  )
}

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
  const change: Change = (next) => setAnswers({ ...answers, ...next })
  const changed = readingOf(answers) !== readingOf(read)
  const saves = offeredRows(review).filter(({ at }) => !answers.leftOut.includes(at)).length
  const check = () => send(historyFields(review, answers, 'check'))
  const parts = { review, answers, change }
  return (
    <EditorScreen
      title={words.title}
      error={error}
      busy={busy}
      ready={changed || saves > 0}
      onSave={changed ? check : () => send(historyFields(review, answers, 'save'))}
      saveLabel={changed ? words.again : counted(words.save, saves)}
      {...(changed ? { busyLabel: words.checking } : {})}
      actions={<Button label={words.restart} variant="quiet" disabled={busy} onPress={restart} />}
    >
      {notice === null ? null : <Notice tone="warn">{noticeText(notice, words.notice)}</Notice>}
      <ReadingPart {...parts} />
      <HoldingsPart {...parts} />
      {changed ? null : <OutlookPart outlooks={review.outlooks} />}
      <RowsPart {...parts} />
      {changed ? <Note>{words.changed}</Note> : null}
    </EditorScreen>
  )
}

export default function TransactionsImportScreen() {
  const { t } = useI18n()
  const words = t.history
  const { api } = useSession()
  const invalidate = useInvalidateLedger()
  const [text, setText] = useState('')
  const [answer, setAnswer] = useState<HistoryImportAnswer | null>(null)
  // Each answer starts the review again, so that every choice stands as the list was read.
  const [step, setStep] = useState(0)
  const { busy, error, run } = useWrite({ text })

  const send = (
    fields: readonly (readonly [string, string])[],
    file: PickedFile | null = null,
  ): Promise<void> =>
    run(async () => {
      const next = await api.importHistory(fields, file)
      setAnswer(next)
      setStep((before) => before + 1)
      const saved = next.state === 'saved' || next.notice?.code === 'partly-saved'
      if (saved) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        await invalidate()
      }
    })

  async function pick() {
    // Android names a CSV file in many ways, so any file can be chosen and the server judges it.
    const picked = await DocumentPicker.getDocumentAsync({
      type: '*/*',
      copyToCacheDirectory: true,
    })
    const asset = picked.canceled ? undefined : picked.assets[0]
    if (asset === undefined) {
      return
    }
    if ((asset.size ?? 0) > MAX_LIST_BYTES) {
      await run(() =>
        Promise.reject(new ApiError('That file is too large.', 413, 'import-too-large')),
      )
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
        restart={() => setAnswer(null)}
      />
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
  row: {
    minHeight: TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
})
