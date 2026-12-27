import { useCallback, useEffect } from 'react'
import { Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useI18n } from '@/i18n'
import { useSession } from '@/lib/session'
import { Button, Wordmark } from './primitives'
import { MAX_FONT_SCALE, space, useColors } from './theme'

export function BiometricGate() {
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
