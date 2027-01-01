import { useCallback, useEffect } from 'react'
import { BackHandler, Keyboard, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useI18n } from '@/i18n'
import { useSession } from '@/lib/session'
import { Button, Wordmark } from './primitives'
import { MAX_FONT_SCALE, space, useColors } from './theme'

/** The lock. With `keepsLedger` what the member had open lies under it, text being typed included. */
export function BiometricGate({ keepsLedger }: { readonly keepsLedger: boolean }) {
  const c = useColors()
  const { t } = useI18n()
  const { unlockWithBiometrics, signOut } = useSession()

  const unlock = useCallback(
    () =>
      unlockWithBiometrics({ promptMessage: t.auth.unlockPrompt, cancelLabel: t.common.cancel }),
    [unlockWithBiometrics, t],
  )

  useEffect(() => {
    void unlock()
  }, [unlock])

  useEffect(() => {
    Keyboard.dismiss()
  }, [])

  // Back must not reach what lies under the lock. Leaving the app by it would throw that away.
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!keepsLedger) {
        BackHandler.exitApp()
      }
      return true
    })
    return () => back.remove()
  }, [keepsLedger])

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }}>
      <View
        style={{
          flex: 1,
          justifyContent: 'center',
          padding: space.xl,
          gap: space.lg,
          maxWidth: 420,
          width: '100%',
          alignSelf: 'center',
        }}
      >
        <Wordmark size={28} />
        <Text
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={{ fontSize: 20, fontWeight: '600', color: c.ink }}
        >
          {t.auth.lockedTitle}
        </Text>
        <Text
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={{ fontSize: 14, lineHeight: 20, color: c.inkSoft }}
        >
          {t.auth.lockedLede}
        </Text>
        <Button label={t.auth.unlockButton} onPress={() => void unlock()} />
        <Button label={t.auth.signOutInstead} variant="quiet" onPress={() => void signOut(null)} />
      </View>
    </SafeAreaView>
  )
}
