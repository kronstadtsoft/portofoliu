import * as ScreenCapture from 'expo-screen-capture'
import { useEffect, useState } from 'react'
import { AppState, Platform, StyleSheet, View } from 'react-native'
import { useAppSwitcherShield } from '@/lib/privacy'
import { useSession } from '@/lib/session'
import { Wordmark } from './primitives'
import { useColors } from './theme'

/**
 * Covers the screen with a calm Portofoliu cover whenever the app leaves the foreground
 * while signed in and the user enabled App-Switcher Privacy Shield. On Android it also
 * enables FLAG_SECURE while active so OS recents thumbnails never leak ledger figures.
 */
export function PrivacyShield() {
  const c = useColors()
  const { status } = useSession()
  const shieldEnabled = useAppSwitcherShield()
  const [obscured, setObscured] = useState(false)

  const active = shieldEnabled && status === 'signed-in'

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
    if (!active) {
      setObscured(false)
      return
    }
    const sub = AppState.addEventListener('change', (nextState) => {
      setObscured(nextState !== 'active')
    })
    return () => sub.remove()
  }, [active])

  if (!obscured) {
    return null
  }

  return (
    <View
      accessible={true}
      accessibilityLabel="Portofoliu privacy cover"
      style={[styles.cover, { backgroundColor: c.paper }]}
    >
      <Wordmark size={30} />
    </View>
  )
}

const styles = StyleSheet.create({
  cover: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 9999,
    elevation: 9999,
  },
})
