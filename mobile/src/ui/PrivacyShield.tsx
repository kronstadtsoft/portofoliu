import * as ScreenCapture from 'expo-screen-capture'
import { useEffect, useState } from 'react'
import { AppState, Platform, StyleSheet, View } from 'react-native'
import { useAppSwitcherShield } from '@/lib/privacy'
import { useSession } from '@/lib/session'
import { Cover } from './Cover'
import { Wordmark } from './primitives'
import { useColors } from './theme'

/**
 * Covers the screen with a calm Portofoliu cover whenever the app leaves the foreground
 * while signed in and the user enabled App-Switcher Privacy Shield, or the biometric lock, which
 * comes only once the app is opened again. On Android the shield also enables FLAG_SECURE, so OS
 * recents thumbnails never leak ledger figures. The lock alone leaves screenshots possible.
 */
export function PrivacyShield() {
  const c = useColors()
  const { status, biometricEnabled } = useSession()
  const shieldEnabled = useAppSwitcherShield()
  const [obscured, setObscured] = useState(false)

  const signedIn = status === 'signed-in'
  const active = shieldEnabled && signedIn
  const covers = (shieldEnabled || biometricEnabled) && signedIn

  useEffect(() => {
    if (Platform.OS === 'android') {
      if (active) {
        void ScreenCapture.preventScreenCaptureAsync('portofoliu-privacy-shield').catch(
          () => undefined,
        )
      } else {
        void ScreenCapture.allowScreenCaptureAsync('portofoliu-privacy-shield').catch(
          () => undefined,
        )
      }
    }
    return () => {
      if (Platform.OS === 'android') {
        void ScreenCapture.allowScreenCaptureAsync('portofoliu-privacy-shield').catch(
          () => undefined,
        )
      }
    }
  }, [active])

  useEffect(() => {
    if (!covers) {
      setObscured(false)
      return
    }
    const sub = AppState.addEventListener('change', (nextState) => {
      setObscured(nextState !== 'active')
    })
    return () => sub.remove()
  }, [covers])

  if (!obscured) {
    return null
  }

  return (
    <Cover>
      <View
        accessible={true}
        accessibilityLabel="Portofoliu"
        style={[styles.cover, { backgroundColor: c.paper }]}
      >
        <Wordmark size={30} />
      </View>
    </Cover>
  )
}

const styles = StyleSheet.create({
  cover: { flex: 1, alignItems: 'center', justifyContent: 'center' },
})
