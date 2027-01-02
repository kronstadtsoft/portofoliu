import { CURRENCY_CODES, type CurrencyCode } from '@portfolio/shared'
import * as Crypto from 'expo-crypto'
import { Stack, useIsFocused, usePreventRemove } from 'expo-router'
import { type ReactNode, useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import type { HeldDraft } from '@/hooks/useDraft'
import { useInvalidateLedger } from '@/hooks/useLedger'
import { fill, useI18n } from '@/i18n'
import { ApiError } from '@/lib/api'
import { closeScreen } from '@/lib/closeScreen'
import { readDecimal } from '@/lib/decimalMark'
import type { DraftProblems, SaveBody } from '@/lib/drafts'
import { errorText } from '@/lib/errors'
import { formatQuantity } from '@/lib/format'
import { closeKeyboard } from '@/lib/keyboard'
import { Button, Chip, Field, type FieldProps, Note, Notice, ScreenScroll } from './primitives'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from './theme'
import { useAsk } from './useAsk'

/** The value at a field's path, such as `scenarios.0.value`. */
const valueAt = (draft: unknown, path: string): unknown =>
  path
    .split('.')
    .reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], draft)

/** One id for the record an editor makes, so sending it again after a lost answer adds no copy. */
export function useRequestId(): string {
  const [id] = useState(() => Crypto.randomUUID())
  return id
}

interface Refusal {
  readonly problems: DraftProblems
  /** A reason that belongs to no single field. */
  readonly reason: string | null
  /** What was refused. The refusal goes once the member changes it. */
  readonly draft: object
}

const NOTHING_REFUSED: Refusal = { problems: {}, reason: null, draft: {} }

const NOTHING_HELD: HeldDraft = { unsaved: false, newer: null }

function useAskToDiscard(): (discard: () => void) => void {
  const { t } = useI18n()
  const ask = useAsk()
  return (discard) =>
    ask(t.common.unsavedTitle, t.common.unsavedBody, [
      { text: t.common.keepEditing, style: 'cancel' },
      { text: t.common.discard, style: 'destructive', onPress: discard },
    ])
}

interface Failure {
  readonly text: string
  /** The record has a newer version than the one that was edited. */
  readonly stale: boolean
}

/** Runs one write at a time and keeps its failure where the form can show it. */
export function useWrite(draft: object, held: HeldDraft = NOTHING_HELD) {
  const { t } = useI18n()
  const ask = useAsk()
  const askToDiscard = useAskToDiscard()
  const invalidate = useInvalidateLedger()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [refused, setRefused] = useState<Refusal>(NOTHING_REFUSED)
  const [leaving, setLeaving] = useState<{ readonly go: () => void } | null>(null)
  const focused = useIsFocused()

  // After the render that lets go of the editor, or its guard would stop the way out. Under another
  // screen, such as one a tapped alert opened, it waits: iOS cannot take a sheet out of the middle.
  useEffect(() => {
    if (focused) {
      leaving?.go()
    }
  }, [leaving, focused])

  /** `writes` is false for a question that cannot have changed the ledger, whatever it answers. */
  async function run(write: () => Promise<void>, { writes = true } = {}) {
    setBusy(true)
    setFailure(null)
    setRefused(NOTHING_REFUSED)
    await closeKeyboard()
    try {
      await write()
    } catch (err) {
      setFailure({
        text: errorText(err, t),
        stale: err instanceof ApiError && err.code === 'stale-write',
      })
      // The write may have reached the record all the same, or met a newer version of it.
      if (writes) {
        void invalidate()
      }
    } finally {
      setBusy(false)
    }
  }

  /** Writes what an editor read from its fields, or marks the fields that stop it. */
  function save(read: SaveBody, write: (body: Record<string, unknown>) => Promise<void>) {
    setRefused({ problems: read.ok ? {} : read.problems, reason: null, draft })
    if (read.ok) {
      void run(() => write(read.body))
    } else {
      setFailure({ text: t.common.fixFields, stale: false })
    }
  }

  function problem(field: string): string | null {
    const found = refused.problems[field]
    // The mark goes once the field holds something else; the next save reads it again.
    const changed = valueAt(draft, field) !== valueAt(refused.draft, field)
    return found === undefined || changed ? null : t.common.problems[found]
  }

  function confirm(title: string, message: string, write: () => Promise<void>, label?: string) {
    ask(title, message, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: label ?? t.common.delete,
        style: label === undefined ? 'destructive' : 'default',
        onPress: () => void run(write),
      },
    ])
  }

  /** Takes back what the last attempt said, for an editor that starts over. */
  const clear = () => setFailure(null)

  /** Stops a save for a reason that belongs to no single field, until any field changes. */
  function refuse(reason: string) {
    setFailure(null)
    setRefused({ problems: {}, reason, draft })
  }
  // By value, since an editor may build its draft again on every render.
  const standing =
    refused.reason !== null && JSON.stringify(refused.draft) === JSON.stringify(draft)

  const { newer } = held
  const settle = (how: () => void) => () => {
    how()
    setFailure(null)
  }
  const guard: HeldDraft = {
    unsaved: (held.unsaved || busy) && leaving === null,
    newer:
      failure?.stale && newer !== null
        ? { take: settle(newer.take), keep: settle(newer.keep) }
        : null,
  }

  /** Closes a saved editor without waiting for the screens behind it to read the record again. */
  function leave(go: () => void = closeScreen) {
    void invalidate()
    setLeaving({ go })
  }

  /** For a button that closes the editor without saving what is typed in it. */
  const orKeepEditing = (then: () => void) => () => (held.unsaved ? askToDiscard(then) : then())

  return {
    busy,
    guard,
    error: failure?.text ?? (standing ? refused.reason : null),
    problem,
    run,
    save,
    refuse,
    clear,
    confirm,
    leave,
    orKeepEditing,
  }
}

/**
 * The frame of every editor that slides up over the app: a title, a way out that saves nothing,
 * and the reason for a refused save beside the button that was pressed.
 */
export function EditorScreen({
  title,
  error,
  busy,
  ready = true,
  onSave,
  saveLabel,
  busyLabel,
  over = false,
  guard = NOTHING_HELD,
  children,
  actions,
}: {
  readonly title: string
  readonly error: string | null
  readonly busy: boolean
  /** False until the record being edited has loaded, so a save cannot replace it with blanks. */
  readonly ready?: boolean
  readonly onSave: () => void
  readonly saveLabel?: string
  readonly busyLabel?: string
  /** Nothing is left to cancel, only to close. */
  readonly over?: boolean
  readonly guard?: HeldDraft
  readonly children: ReactNode
  readonly actions?: ReactNode
}) {
  const c = useColors()
  const { t } = useI18n()
  const askToDiscard = useAskToDiscard()
  const [discarded, setDiscarded] = useState(false)
  usePreventRemove(guard.unsaved && !discarded, ({ repeat }) => {
    // A running save closes the editor itself.
    if (!busy) {
      askToDiscard(() => {
        setDiscarded(true)
        repeat()
      })
    }
  })
  return (
    <>
      <Stack.Screen
        options={{
          title,
          // Android would draw its back arrow in the empty place.
          ...(over ? { headerBackVisible: false } : {}),
          headerLeft: () =>
            over ? null : (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: busy }}
                // A running save closes the editor itself, and cannot be taken back.
                disabled={busy}
                onPress={closeScreen}
                style={[styles.cancel, { opacity: busy ? 0.55 : 1 }]}
              >
                <Text
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={{ fontSize: 16, color: c.accent }}
                >
                  {t.common.cancel}
                </Text>
              </Pressable>
            ),
        }}
      />
      <ScreenScroll keyboardAware={true}>
        {children}
        {error === null ? null : <Notice tone="alert">{error}</Notice>}
        {guard.newer === null ? null : (
          <View style={{ gap: space.sm }}>
            <Note>{t.common.newerBody}</Note>
            <Button label={t.common.takeNewer} variant="quiet" onPress={guard.newer.take} />
            <Button label={t.common.keepMine} variant="quiet" onPress={guard.newer.keep} />
          </View>
        )}
        <Button
          label={busy ? (busyLabel ?? t.common.saving) : (saveLabel ?? t.common.save)}
          busy={busy}
          disabled={!ready}
          onPress={onSave}
        />
        {actions ? <View style={{ gap: space.sm, marginTop: space.sm }}>{actions}</View> : null}
      </ScreenScroll>
    </>
  )
}

/** A number field that says how it read an entry that could mean two numbers. */
export function DecimalField({
  value,
  hint,
  total = false,
  ...field
}: FieldProps & {
  readonly value: string
  /** A sum of money, read as `parseTotal` does. */
  readonly total?: boolean
}) {
  const { t, locale } = useI18n()
  const entry = readDecimal(value, total)
  const shown = (amount: number): string => formatQuantity(amount, locale, 20)
  const reading =
    entry.kind === 'number' && entry.ambiguous !== null
      ? fill(t.common.readAs, {
          value: shown(entry.value),
          other: shown(entry.ambiguous.other),
        })
      : hint
  return (
    <Field
      keyboardType="decimal-pad"
      {...field}
      value={value}
      {...(reading === undefined ? {} : { hint: reading })}
    />
  )
}

export function ChipRow({ children }: { readonly children: ReactNode }) {
  return (
    <ScrollView
      horizontal={true}
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.chipRow}
    >
      {children}
    </ScrollView>
  )
}

export function ChipWrap({ children }: { readonly children: ReactNode }) {
  return <View style={styles.chipWrap}>{children}</View>
}

export function CurrencyChips({
  value,
  onChange,
}: {
  readonly value: CurrencyCode
  readonly onChange: (code: CurrencyCode) => void
}) {
  return (
    <ChipRow>
      {CURRENCY_CODES.map((code) => (
        <Chip key={code} label={code} selected={value === code} onPress={() => onChange(code)} />
      ))}
    </ChipRow>
  )
}

const styles = StyleSheet.create({
  cancel: { minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: space.sm },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chipRow: { gap: 8, paddingVertical: 2 },
})
