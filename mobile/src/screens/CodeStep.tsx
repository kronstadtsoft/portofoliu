import {
  ACCOUNT_SUSPENDED_CODE,
  TWO_STEP_EXPIRED_CODE,
  TWO_STEP_WRONG_CODE,
} from '@portfolio/shared'
import { useEffect, useRef, useState } from 'react'
import { BackHandler, Pressable, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useI18n } from '@/i18n'
import { ApiError } from '@/lib/api'
import { errorText } from '@/lib/errors'
import { closeKeyboard } from '@/lib/keyboard'
import {
  Button,
  Card,
  DisplayHeading,
  Field,
  Notice,
  ScreenScroll,
  type TextInputHandle,
  type ViewHandle,
} from '@/ui/primitives'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from '@/ui/theme'

/** The second step of a sign-in, for a member who turned it on. */
export function CodeStep({
  onCode,
  onRestart,
}: {
  readonly onCode: (code: string) => Promise<void>
  /** Back to the sign-in form, with the reason when the first step no longer counts. */
  readonly onRestart: (reason: string | null) => void
}) {
  const c = useColors()
  const { t } = useI18n()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const codeRef = useRef<TextInputHandle>(null)
  const submitRef = useRef<ViewHandle>(null)

  // Android's Back button would otherwise leave the app. No page is behind this one.
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!busy) {
        onRestart(null)
      }
      return true
    })
    return () => back.remove()
  }, [busy, onRestart])

  async function submit() {
    if (busy) {
      return
    }
    setError(null)
    if (code.trim() === '') {
      setError(t.auth.twoStepMissing)
      return
    }
    setBusy(true)
    await closeKeyboard(codeRef.current)
    try {
      await onCode(code.trim())
    } catch (err) {
      const reason = errorText(err, t)
      if (
        err instanceof ApiError &&
        (err.code === TWO_STEP_EXPIRED_CODE || err.code === ACCOUNT_SUSPENDED_CODE)
      ) {
        onRestart(reason)
        return
      }
      if (err instanceof ApiError && err.code === TWO_STEP_WRONG_CODE) {
        setCode('')
      }
      setError(reason)
      setBusy(false)
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }}>
      <ScreenScroll
        keyboardAware={true}
        contentStyle={{
          flexGrow: 1,
          justifyContent: 'center',
          padding: space.xl,
          paddingBottom: space.xl,
          maxWidth: 440,
        }}
      >
        <View style={{ gap: space.sm }}>
          <DisplayHeading title={t.auth.twoStepTitle} />
          <Text
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={{ fontSize: 14, lineHeight: 20, color: c.inkSoft }}
          >
            {t.auth.twoStepBody}
          </Text>
        </View>
        {error ? <Notice tone="alert">{error}</Notice> : null}
        <Card style={{ gap: space.md }}>
          <Field
            inputRef={codeRef}
            keepWith={submitRef}
            label={t.auth.twoStepCode}
            value={code}
            onChangeText={setCode}
            autoFocus={true}
            autoCapitalize="characters"
            autoCorrect={false}
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            returnKeyType="done"
            onSubmitEditing={() => void submit()}
          />
          <Button
            label={busy ? t.auth.signingIn : t.auth.signInButton}
            busy={busy}
            onPress={() => void submit()}
            ref={submitRef}
          />
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => onRestart(null)}
            style={{ minHeight: TOUCH, justifyContent: 'center' }}
          >
            <Text
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={{ fontSize: 14, color: c.accent, fontWeight: '500' }}
            >
              {t.auth.twoStepRestart}
            </Text>
          </Pressable>
        </Card>
      </ScreenScroll>
    </SafeAreaView>
  )
}
