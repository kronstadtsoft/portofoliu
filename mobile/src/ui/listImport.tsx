import {
  CURRENCY_CODES,
  type CurrencyCode,
  type DecimalMark,
  type ListingHint,
  MAX_WORKBOOK_BYTES,
  type SymbolSearch,
} from '@portfolio/shared'
import * as DocumentPicker from 'expo-document-picker'
import * as Haptics from 'expo-haptics'
import { type ReactNode, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { isDemo } from '@/demo/backend'
import { useInvalidateLedger } from '@/hooks/useLedger'
import { counted, fill, useI18n } from '@/i18n'
import { ApiError, type ImportFields, type PickedFile } from '@/lib/api'
import { closeScreen } from '@/lib/closeScreen'
import { useSession } from '@/lib/session'
import { ChipWrap, EditorScreen, useWrite } from './forms'
import { Button, Chip, Field, Note, Notice } from './primitives'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from './theme'

export function Label({ children }: { readonly children: string }) {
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

/** The mark before a row that can be ticked. The row itself says to a screen reader if it is. */
export function Tick({ state }: { readonly state: 'on' | 'off' | 'none' }) {
  const c = useColors()
  return (
    <Text
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      importantForAccessibility="no"
      accessibilityElementsHidden={true}
      style={{ width: 20, fontSize: 17, color: state === 'off' ? c.inkFaint : c.accent }}
    >
      {{ on: '✓', off: '○', none: '' }[state]}
    </Text>
  )
}

export function Choice<Value extends string | number | null | undefined>({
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

export function MarkChoice({
  value,
  onChange,
}: {
  readonly value: DecimalMark | null
  readonly onChange: (mark: DecimalMark) => void
}) {
  const { t } = useI18n()
  return (
    <Choice<DecimalMark | null>
      label={t.history.numbers}
      value={value}
      options={[
        { value: ',', label: '1.234,56' },
        { value: '.', label: '1,234.56' },
      ]}
      onChange={(mark) => {
        if (mark !== null) {
          onChange(mark)
        }
      }}
    />
  )
}

/** One choice of column for each thing a list can say. */
export function ColumnChoices<Name extends string>({
  fields,
  labels,
  headers,
  value: picked,
  onChange,
}: {
  readonly fields: readonly Name[]
  readonly labels: Readonly<Record<Name, string>>
  readonly headers: readonly string[]
  readonly value: Readonly<Partial<Record<Name, number>>>
  readonly onChange: (columns: Readonly<Partial<Record<Name, number>>>) => void
}) {
  const { t } = useI18n()
  const options = [
    { value: null, label: t.history.notListed },
    ...headers.map((label, value) => ({ value, label })),
  ]
  return fields.map((field) => (
    <Choice<number | null>
      key={field}
      label={labels[field]}
      value={picked[field] ?? null}
      options={options}
      onChange={(column) => {
        const next: Partial<Record<Name, number>> = { ...picked }
        if (column === null) {
          delete next[field]
        } else {
          next[field] = column
        }
        onChange(next)
      }}
    />
  ))
}

export function CurrencyChoice({
  value,
  onChange,
}: {
  readonly value: CurrencyCode
  readonly onChange: (currency: CurrencyCode) => void
}) {
  const { t } = useI18n()
  return (
    <Choice
      label={t.history.fallback}
      value={value}
      options={CURRENCY_CODES.map((code) => ({ value: code, label: code }))}
      onChange={onChange}
    />
  )
}

/** The sheet of a file that was read, and how to read another one of it. */
export interface SheetPick {
  readonly name: string
  /** Empty when an older server does not name the others. */
  readonly all: readonly string[]
  /** Why the last sheet that was asked for could not be read. */
  readonly problem: string | null
  /** Takes back what was said about the other sheet. */
  readonly stay: () => void
  /** With the fields that changed since the file was sent. */
  readonly read: (name: string, changed?: ImportFields) => void
}

/** Says which sheet of a file was read, and offers the others. */
export function SheetChoice({
  sheet,
  changed = [],
}: {
  readonly sheet: SheetPick | null
  readonly changed?: ImportFields
}) {
  const { t } = useI18n()
  if (sheet === null) {
    return null
  }
  return sheet.all.length < 2 ? (
    <Notice>{fill(t.history.sheet, { sheet: sheet.name })}</Notice>
  ) : (
    <>
      <Choice
        label={t.history.sheetChoice}
        value={sheet.name}
        options={sheet.all.map((name) => ({ value: name, label: name }))}
        onChange={(name) => {
          if (name === sheet.name) {
            sheet.stay()
          } else {
            sheet.read(name, changed)
          }
        }}
      />
      {sheet.problem === null ? null : <Notice tone="alert">{sheet.problem}</Notice>}
    </>
  )
}

/** Looks for the symbols of a list by ISIN, and says how far the last search came. */
export function SymbolSearchPart({
  search,
  onFind,
}: {
  /** Undefined from a server that cannot search. */
  readonly search: SymbolSearch | undefined
  readonly onFind: () => void
}) {
  const { t } = useI18n()
  const words = t.history.search
  if (search === undefined || (search.last === null && search.toFind === 0)) {
    return null
  }
  const { last, toFind } = search
  const said =
    last === null
      ? []
      : [
          ...(last.found > 0
            ? [fill(words.found, { found: String(last.found) })]
            : last.stopped === null
              ? [words.none]
              : []),
          ...(last.left === 0
            ? []
            : last.stopped === 'reread' || last.stopped === 'unavailable'
              ? [words[last.stopped]]
              : [counted(words.busy, last.left)]),
        ]
  return (
    <>
      {said.length === 0 || last === null ? null : (
        <Notice {...(last.stopped === null ? {} : { tone: 'warn' })}>{said.join(' ')}</Notice>
      )}
      {toFind === 0 ? null : (
        <>
          <Note>{words.hint}</Note>
          <Button label={words.find} variant="quiet" onPress={onFind} />
        </>
      )}
    </>
  )
}

/** Whether the search left the symbol of a row to the member. */
export const wantsSymbol = (listing: ListingHint | null | undefined): boolean =>
  listing ? 'several' in listing : false

/** What the search found for one row: the listing it filled in, or the ones to choose from. */
export function ListingPart({
  listing,
  name,
  symbol,
  read,
  onPick,
}: {
  readonly listing: ListingHint | null | undefined
  readonly name: string
  /** As it stands now, and as the list was last read. */
  readonly symbol: string
  readonly read: string
  readonly onPick: (symbol: string) => void
}) {
  const { t } = useI18n()
  const words = t.history.search
  if (!listing) {
    return null
  }
  if ('found' in listing) {
    return symbol === read ? <Note>{fill(words.listing, { listing: listing.found })}</Note> : null
  }
  const { several } = listing
  return several.length === 0 ? (
    <Note>{words.noListing}</Note>
  ) : (
    <View style={{ gap: space.xs }}>
      <Note>{words.several}</Note>
      <ChipWrap>
        {several.map((one) => (
          <Chip
            key={one}
            label={one}
            accessibilityLabel={`${name}: ${one}`}
            selected={one === symbol}
            onPress={() => onPick(one)}
          />
        ))}
      </ChipWrap>
    </View>
  )
}

/** An import with one thing to say and nothing to ask. */
export function ImportEnd({
  title,
  children,
}: {
  readonly title: string
  readonly children: ReactNode
}) {
  const { t } = useI18n()
  return (
    <EditorScreen
      title={title}
      error={null}
      busy={false}
      over={true}
      onSave={closeScreen}
      saveLabel={t.common.done}
    >
      {children}
    </EditorScreen>
  )
}

type ImportAnswer<Review> =
  | { readonly state: 'saved'; readonly count: number }
  | (Review & { readonly state: 'review'; readonly notice: { readonly code: string } | null })

/** The steps of an import: each answer of the server is the next thing to show. */
export function useImportSteps<
  Review extends {
    readonly review: { readonly sheet?: string | null; readonly sheets?: readonly string[] }
  },
>(
  call: (fields: ImportFields, file: PickedFile | null) => Promise<ImportAnswer<Review>>,
  draft: object = {},
) {
  const { t } = useI18n()
  const invalidate = useInvalidateLedger()
  // Kept here, so that starting over brings a pasted list back to be corrected.
  const [text, setText] = useState('')
  const [answer, setAnswer] = useState<ImportAnswer<Review> | null>(null)
  // Each answer starts the review again, so that every choice stands as the list was read.
  const [step, setStep] = useState(0)
  // Only the answer to a file names its sheets. The checks after it send the text that was read.
  const [read, setRead] = useState<{
    readonly name: string
    readonly all: readonly string[]
    readonly fields: ImportFields
    readonly file: PickedFile
  } | null>(null)
  const { busy, error, run, refuse, clear } = useWrite({ ...draft, text })
  // The other errors stand beside the button that was pressed, far below the sheets.
  const [forSheet, setForSheet] = useState<string | null>(null)
  const [saves, setSaves] = useState(false)

  const send = (fields: ImportFields, file: PickedFile | null = null): void => {
    setForSheet(null)
    const saving = fields.some(([name, value]) => name === 'intent' && value === 'save')
    setSaves(saving)
    void run(
      async () => {
        const next = await call(fields, file).catch((reason: unknown) => {
          throw file === null ? reason : ofFile(reason)
        })
        setAnswer(next)
        if (next.state === 'review' && next.review.sheet && file !== null) {
          const { sheet: name, sheets: all = [] } = next.review
          setRead({ name, all, fields, file })
        }
        setStep((before) => before + 1)
        if (next.state === 'saved' || (next.notice !== null && savedSome(next.notice))) {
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

  const restart = () => {
    clear()
    setForSheet(null)
    setRead(null)
    setAnswer(null)
  }

  const sheet: SheetPick | null = read && {
    name: read.name,
    all: read.all,
    problem:
      forSheet === null || error === null
        ? null
        : fill(t.history.sheetFailed, { sheet: forSheet, reason: error }),
    stay: () => {
      if (forSheet !== null) {
        clear()
      }
    },
    read: (name, changed = []) => {
      const given = new Map([...read.fields, ...changed, ['sheet', name]])
      send([...given], read.file)
      setForSheet(name)
    },
  }

  return {
    answer,
    sheet,
    step,
    send,
    restart,
    busyLabel: saves ? t.common.saving : t.history.checking,
    start: { text, setText, busy, error: forSheet === null ? error : null, refuse, send },
  }
}

/** The server asks for a file when it found no list, also in one that was chosen. */
const ofFile = (reason: unknown): unknown =>
  reason instanceof ApiError && reason.code === 'import-empty'
    ? new ApiError(reason.message, reason.status, 'import-no-list')
    : reason

const savedSome = (notice: { readonly code: string; readonly saved?: number }): boolean =>
  notice.code === 'partly-saved' && (notice.saved ?? 0) > 0

/** What a notice says, with its numbers in it when it has any. */
export function noticeText<Code extends string>(
  notice: { readonly code: Code; readonly saved?: number; readonly of?: number },
  words: Readonly<Record<Code, string>>,
): string {
  return fill(words[notice.code], { saved: String(notice.saved), of: String(notice.of) })
}

/** Takes no touch while a list is read: the answer would throw away what was changed meanwhile. */
export function Held({ busy, children }: { readonly busy: boolean; readonly children: ReactNode }) {
  return (
    <View
      pointerEvents={busy ? 'none' : 'auto'}
      accessibilityElementsHidden={busy}
      importantForAccessibility={busy ? 'no-hide-descendants' : 'auto'}
      style={{ gap: space.lg, opacity: busy ? 0.55 : 1 }}
    >
      {children}
    </View>
  )
}

/** Lets the member choose a file, and says why when it cannot be read or is too large. */
export function usePickFile(
  refuse: (reason: string) => void,
  take: (file: PickedFile) => void,
  most: number,
  what: 'import' | 'fund' = 'import',
): () => Promise<void> {
  const { t } = useI18n()
  const { session } = useSession()
  return async () => {
    if (session !== null && isDemo(session.origin)) {
      refuse(t.common.failures[`${what}-sample`])
      return
    }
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
    if ((asset.size ?? 0) > most) {
      refuse(t.common.failures[`${what}-too-large`])
      return
    }
    take({ uri: asset.uri, name: asset.name, mimeType: asset.mimeType ?? 'text/csv' })
  }
}

/** The first step of an import: a file to choose, or a list to paste. */
export function ImportStart({
  words,
  text,
  setText,
  busy,
  error,
  ready = true,
  refuse,
  send,
  children,
}: {
  readonly words: { readonly title: string; readonly lede: string; readonly pasteHint: string }
  readonly text: string
  readonly setText: (text: string) => void
  readonly busy: boolean
  readonly error: string | null
  /** False while the screen still has to know something before it can read a list. */
  readonly ready?: boolean
  readonly refuse: (reason: string) => void
  readonly send: (fields: ImportFields, file?: PickedFile) => void
  readonly children?: ReactNode
}) {
  const { t } = useI18n()
  const { session } = useSession()

  const pick = usePickFile(refuse, (file) => send([['intent', 'check']], file), MAX_WORKBOOK_BYTES)

  if (session !== null && isDemo(session.origin)) {
    return (
      <ImportEnd title={words.title}>
        <Note>{words.lede}</Note>
        <Notice>{t.common.failures['import-sample']}</Notice>
      </ImportEnd>
    )
  }
  return (
    <EditorScreen
      title={words.title}
      error={error}
      busy={busy}
      guard={{ unsaved: text.trim() !== '', newer: null }}
      ready={ready && text.trim() !== ''}
      onSave={() =>
        send([
          ['intent', 'check'],
          ['text', text],
        ])
      }
      saveLabel={t.history.check}
      busyLabel={t.history.checking}
    >
      <Note>{words.lede}</Note>
      {children}
      <Button
        label={t.history.pick}
        variant="quiet"
        disabled={busy || !ready}
        onPress={() => void pick()}
      />
      <Field
        label={t.history.paste}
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

export const importStyles = StyleSheet.create({
  line: { borderTopWidth: StyleSheet.hairlineWidth },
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
