import {
  HOLDING_KINDS,
  type HoldingKind,
  type HoldingsAnswers,
  type HoldingsImportAnswer,
  type HoldingsNotice,
  type HoldingsReview,
  type HoldingsReviewRow,
  holdingsAnswersOf,
  holdingsFields,
  IMPORT_FIELDS,
  type ImportLine,
  importKind,
} from '@portfolio/shared'
import * as Haptics from 'expo-haptics'
import { router } from 'expo-router'
import { memo, useCallback, useMemo, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useHoldingsQuery, useInvalidateLedger } from '@/hooks/useLedger'
import { counted, fill, useI18n } from '@/i18n'
import { LABELS } from '@/i18n/labels'
import { ApiError, type ImportFields, type PickedFile } from '@/lib/api'
import { errorText } from '@/lib/errors'
import { formatQuantity } from '@/lib/format'
import { useHideAmounts } from '@/lib/privacy'
import { useSession } from '@/lib/session'
import type { AccountItem } from '@/lib/types'
import { EditorScreen, useWrite } from '@/ui/forms'
import {
  Choice,
  ColumnChoices,
  CurrencyChoice,
  ImportEnd,
  ImportStart,
  importStyles,
  Label,
  MarkChoice,
  SheetNote,
  Tick,
} from '@/ui/listImport'
import { Button, Card, Field, Kicker, Note, Notice } from '@/ui/primitives'
import { useMoney } from '@/ui/returns'
import { MAX_FONT_SCALE, space, useColors } from '@/ui/theme'

/** Problems that another symbol or kind can solve, so a row with one opens those fields. */
const FIXED_HERE: readonly string[] = ['symbol', 'debt-with-symbol', 'kind', 'value']

function AccountChoice({
  accounts,
  value,
  onChange,
}: {
  readonly accounts: readonly AccountItem[]
  readonly value: number | null
  readonly onChange: (account: number | null) => void
}) {
  const { t } = useI18n()
  return (
    <Choice<number | null>
      label={t.holdings.account}
      value={value}
      options={[
        ...accounts.map(({ id, name }) => ({ value: id, label: name })),
        { value: null, label: t.common.heldDirectly },
      ]}
      onChange={onChange}
    />
  )
}

/** What would be written, or what would change, one figure on each line. */
function useFigures(): (line: ImportLine | null) => readonly string[] {
  const { t, locale } = useI18n()
  const money = useMoney()
  const hidden = useHideAmounts()
  const words = t.holdingsImport
  return (line) => {
    if (line?.action !== 'create' && line?.action !== 'update') {
      return []
    }
    const figure = <T,>(
      label: string,
      change: { readonly from?: T | null; readonly to: T | null } | undefined,
      say: (value: T) => string,
    ): readonly string[] => {
      const { from = null, to = null } = change ?? {}
      return to === null ? [] : [`${label} ${from === null ? '' : `${say(from)} → `}${say(to)}`]
    }
    const { quantity, costBasis, manualValue } =
      line.action === 'create'
        ? {
            quantity: { to: line.holding.quantity },
            costBasis: { to: line.holding.costBasis },
            manualValue: { to: line.holding.manualValue },
          }
        : line.changes
    return [
      // Units times a public price would give the hidden amount away.
      ...(hidden
        ? []
        : figure(words.field.quantity, quantity, (units) => formatQuantity(units, locale))),
      ...figure(words.cost, costBasis, ({ amount, currency }) => money(amount, currency)),
      ...figure(words.field.value, manualValue, ({ amount, currency }) => money(amount, currency)),
      ...(line.action === 'update' && line.changes.valuedOn !== undefined ? [words.confirmed] : []),
    ]
  }
}

interface RowProps {
  readonly row: HoldingsReviewRow
  readonly first: boolean
  readonly symbol: string
  readonly kind: HoldingKind | null
  readonly leftOut: boolean
  readonly onToggle: (at: number) => void
  readonly onSymbol: (at: number, symbol: string) => void
  readonly onKind: (at: number, kind: HoldingKind | null) => void
}

const ListRow = memo(function HoldingRow({
  row,
  first,
  symbol,
  kind,
  leftOut,
  onToggle,
  onSymbol,
  onKind,
}: RowProps) {
  const c = useColors()
  const { t, locale } = useI18n()
  const words = t.holdingsImport
  const kinds = LABELS[locale].holdingKind
  const figures = useFigures()
  const { at, line, failure } = row
  const problem = line?.action === 'problem' ? line.problem : null
  const [open, setOpen] = useState(problem !== null && FIXED_HERE.includes(problem))
  const name = row.name || fill(t.history.row, { n: String(at + 1) })
  // An import never changes the kind of a holding that is already there.
  const known = line?.action === 'update' || line?.action === 'unchanged'

  const verdict = (): string | null => {
    if (failure !== null) {
      return errorText(new ApiError(failure.message, 0, failure.code), t)
    }
    if (leftOut) {
      return words.leftOut
    }
    switch (line?.action) {
      case 'problem':
        return words.problem[line.problem]
      case 'unchanged':
        return words.unchanged
      case 'update':
        return words.update
      case 'create':
        return fill(words.create, { kind: kinds[importKind(line.holding)] })
      default:
        return null
    }
  }
  const said = verdict()
  const warnings =
    line?.action === 'create' && !leftOut
      ? [
          ...(line.elsewhere.length === 0 ? [] : [words.elsewhere]),
          ...(line.unchecked === true ? [words.unchecked] : []),
        ]
      : []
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
          accessibilityState={{ checked: !leftOut }}
          onPress={() => {
            void Haptics.selectionAsync()
            onToggle(at)
          }}
          style={[importStyles.row, importStyles.first, { flex: 1 }]}
        >
          <Tick state={leftOut ? 'off' : 'on'} />
          <View style={{ flex: 1, gap: 2 }}>
            <Label>{name}</Label>
            {symbol === '' || symbol === name ? null : <Note>{symbol}</Note>}
            {(leftOut ? [] : figures(line)).map((figure) => (
              <Note key={figure}>{figure}</Note>
            ))}
            {said === null ? null : (
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{
                  fontSize: 12,
                  color: failure !== null || (problem !== null && !leftOut) ? c.down : c.inkSoft,
                }}
              >
                {said}
              </Text>
            )}
            {warnings.map((warning) => (
              <Text
                key={warning}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{ fontSize: 12, color: c.flagInk }}
              >
                {warning}
              </Text>
            ))}
          </View>
        </Pressable>
        {open ? null : (
          <Button
            label={t.history.change}
            accessibilityLabel={fill(words.changeFor, { name })}
            variant="quiet"
            compact={true}
            onPress={() => setOpen(true)}
          />
        )}
      </View>
      {open ? (
        <View style={{ gap: space.sm }}>
          <Field
            label={fill(words.symbolOf, { name })}
            value={symbol}
            onChangeText={(next) => onSymbol(at, next)}
            autoCapitalize="characters"
            autoCorrect={false}
          />
          {known ? null : (
            <Choice<HoldingKind | null>
              label={fill(words.kindOf, { name })}
              value={kind}
              options={[
                { value: null, label: words.noKind },
                ...HOLDING_KINDS.map((value) => ({ value, label: kinds[value] })),
              ]}
              onChange={(next) => onKind(at, next)}
            />
          )}
        </View>
      ) : null}
    </View>
  )
})

/** The answers in a form that is equal when they are, whatever order they were given in. */
const keyOf = ({ columns, leftOut, ...others }: HoldingsAnswers): string =>
  JSON.stringify([
    others,
    IMPORT_FIELDS.map((field) => columns[field] ?? null),
    [...leftOut].sort((a, b) => a - b),
  ])

function noticeText(notice: HoldingsNotice, words: Record<HoldingsNotice['code'], string>): string {
  return notice.code === 'partly-saved'
    ? fill(words[notice.code], { saved: String(notice.saved), of: String(notice.of) })
    : words[notice.code]
}

const COUNTED = ['create', 'update', 'unchanged', 'problem'] as const

function ReviewStep({
  review,
  notice,
  accounts,
  busy,
  error,
  send,
  restart,
}: {
  readonly review: HoldingsReview
  readonly notice: HoldingsNotice | null
  readonly accounts: readonly AccountItem[]
  readonly busy: boolean
  readonly error: string | null
  readonly send: (fields: ImportFields) => void
  readonly restart: () => void
}) {
  const { t } = useI18n()
  const words = t.holdingsImport
  const read = useMemo(() => holdingsAnswersOf(review), [review])
  const [answers, setAnswers] = useState(read)
  const change = (next: Partial<HoldingsAnswers>) => setAnswers((now) => ({ ...now, ...next }))
  const toggle = useCallback(
    (at: number) =>
      setAnswers((now) => ({
        ...now,
        leftOut: now.leftOut.includes(at)
          ? now.leftOut.filter((one) => one !== at)
          : [...now.leftOut, at],
      })),
    [],
  )
  const setSymbol = useCallback(
    (at: number, symbol: string) =>
      setAnswers((now) => ({ ...now, symbols: { ...now.symbols, [at]: symbol } })),
    [],
  )
  const setKind = useCallback(
    (at: number, kind: HoldingKind | null) =>
      setAnswers((now) => ({ ...now, kinds: { ...now.kinds, [at]: kind } })),
    [],
  )
  const unsure = review.decimalMark === null
  const [open, setOpen] = useState(unsure)

  const count = (action: ImportLine['action']) =>
    review.rows.filter(({ line }) => line?.action === action).length
  const saves = count('create') + count('update')
  const changed = keyOf(answers) !== keyOf(read)
  // The server saves only the rows it has shown, so any change is checked before it is saved.
  const checks = changed || review.planKey === ''
  const done = !checks && saves === 0 && count('problem') === 0
  const summary = COUNTED.filter((action) => count(action) > 0)
    .map((action) => counted(words.counts[action], count(action)))
    .join(', ')
  const { leftOut, symbols, kinds, columns, decimalMark, currency, account } = answers
  return (
    <EditorScreen
      title={words.title}
      error={error}
      busy={busy}
      ready={checks ? leftOut.length < review.rows.length : done || saves > 0}
      onSave={
        done
          ? () => router.back()
          : () => send(holdingsFields(review, answers, checks ? 'check' : 'save'))
      }
      saveLabel={
        done ? t.common.done : checks || saves === 0 ? t.history.again : counted(words.save, saves)
      }
      {...(checks ? { busyLabel: t.history.checking } : {})}
      actions={
        <Button label={t.history.restart} variant="quiet" disabled={busy} onPress={restart} />
      }
    >
      {notice === null ? null : <Notice tone="warn">{noticeText(notice, words.notice)}</Notice>}
      <SheetNote sheet={review.sheet} />
      <AccountChoice
        accounts={accounts}
        value={account}
        onChange={(next) => change({ account: next })}
      />
      {unsure ? <Notice tone="warn">{t.history.pickMark}</Notice> : null}
      <Button
        label={open ? t.history.hideReading : t.history.showReading}
        variant="quiet"
        onPress={() => setOpen(!open)}
      />
      {open ? (
        <Card style={{ gap: space.md }}>
          <Kicker>{t.history.reading}</Kicker>
          <MarkChoice value={decimalMark} onChange={(mark) => change({ decimalMark: mark })} />
          <ColumnChoices
            fields={IMPORT_FIELDS}
            labels={words.field}
            headers={review.headers}
            value={columns}
            onChange={(next) => change({ columns: next })}
          />
          <CurrencyChoice value={currency} onChange={(code) => change({ currency: code })} />
        </Card>
      ) : null}
      <Card style={{ paddingBottom: space.sm }}>
        <Kicker>{t.history.rows}</Kicker>
        {review.rows.map((row, index) => (
          <ListRow
            key={row.at}
            row={row}
            first={index === 0}
            symbol={symbols[row.at] ?? ''}
            kind={kinds[row.at] ?? null}
            leftOut={leftOut.includes(row.at)}
            onToggle={toggle}
            onSymbol={setSymbol}
            onKind={setKind}
          />
        ))}
      </Card>
      {review.notListed.length === 0 ? null : (
        <Note>{fill(words.notListed, { names: review.notListed.join(', ') })}</Note>
      )}
      {changed ? (
        <Note>{t.history.changed}</Note>
      ) : summary === '' ? null : (
        <Note>{`${summary}.`}</Note>
      )}
    </EditorScreen>
  )
}

export default function HoldingsImportScreen() {
  const { t } = useI18n()
  const words = t.holdingsImport
  const { api } = useSession()
  const invalidate = useInvalidateLedger()
  const query = useHoldingsQuery('account')
  const accounts = (query.data?.accounts ?? []).filter(({ archived }) => !archived)
  const [picked, setPicked] = useState<number | null | undefined>(undefined)
  const account = picked === undefined ? (accounts[0]?.id ?? null) : picked
  const [answer, setAnswer] = useState<HoldingsImportAnswer | null>(null)
  // Each answer starts the review again, so that every choice stands as the list was read.
  const [step, setStep] = useState(0)
  const { busy, error, run, refuse, clear } = useWrite({ account })

  const send = (fields: ImportFields, file: PickedFile | null = null): void => {
    const saving = fields.some(([name, value]) => name === 'intent' && value === 'save')
    void run(
      async () => {
        const next = await api.importHoldings(fields, file)
        setAnswer(next)
        setStep((before) => before + 1)
        if (
          next.state === 'saved' ||
          (next.notice?.code === 'partly-saved' && next.notice.saved > 0)
        ) {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        }
        if (saving) {
          void invalidate()
        }
      },
      { writes: saving },
    )
  }

  if (answer?.state === 'saved') {
    return (
      <ImportEnd title={words.title}>
        <Notice>{counted(words.saved, answer.count)}</Notice>
      </ImportEnd>
    )
  }
  if (answer !== null) {
    return (
      <ReviewStep
        key={step}
        review={answer.review}
        notice={answer.notice}
        accounts={accounts}
        busy={busy}
        error={error}
        send={send}
        restart={() => {
          clear()
          setPicked(answer.review.account)
          setAnswer(null)
        }}
      />
    )
  }
  return (
    <ImportStart
      words={words}
      busy={busy}
      error={
        error ?? (query.data === undefined && query.isError ? errorText(query.error, t) : null)
      }
      // Without the accounts, the list would be taken for holdings that are in none.
      ready={query.data !== undefined}
      refuse={refuse}
      send={(fields, file) => send([...fields, ['account', String(account ?? '')]], file)}
    >
      <AccountChoice accounts={accounts} value={account} onChange={setPicked} />
      <Note>{words.accountNote}</Note>
    </ImportStart>
  )
}
