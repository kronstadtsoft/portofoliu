import { CURRENCY_CODES, type CurrencyCode } from '@portfolio/shared'
import { router, Stack } from 'expo-router'
import { type ReactNode, useState } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { fill, useI18n } from '@/i18n'
import { ApiError } from '@/lib/api'
import { readDecimal } from '@/lib/decimalMark'
import { closeKeyboard } from '@/lib/keyboard'
import { Button, Chip, Field, type FieldProps, Notice, ScreenScroll } from './primitives'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from './theme'

/** Runs one write at a time and keeps its failure where the form can show it. */
export function useWrite() {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run(write: () => Promise<void>) {
    setBusy(true)
    setError(null)
    await closeKeyboard()
    try {
      await write()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.common.offlineError)
    } finally {
      setBusy(false)
    }
  }

  function confirm(title: string, message: string, write: () => Promise<void>, label?: string) {
    Alert.alert(title, message, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: label ?? t.common.delete,
        style: label === undefined ? 'destructive' : 'default',
        onPress: () => void run(write),
      },
    ])
  }

  return { busy, error, setError, run, confirm }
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
  children,
  actions,
}: {
  readonly title: string
  readonly error: string | null
  readonly busy: boolean
  /** False until the record being edited has loaded, so a save cannot replace it with blanks. */
  readonly ready?: boolean
  readonly onSave: () => void
  readonly children: ReactNode
  readonly actions?: ReactNode
}) {
  const c = useColors()
  const { t } = useI18n()
  return (
    <>
      <Stack.Screen
        options={{
          title,
          headerLeft: () => (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.back()}
              style={styles.cancel}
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
        <Button
          label={busy ? t.common.saving : t.common.save}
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
export function DecimalField({ value, hint, ...field }: FieldProps & { readonly value: string }) {
  const { t, locale } = useI18n()
  const entry = readDecimal(value)
  const shown = (amount: number): string =>
    new Intl.NumberFormat(locale === 'ro' ? 'ro-RO' : 'en-IE', {
      maximumFractionDigits: 20,
    }).format(amount)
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
