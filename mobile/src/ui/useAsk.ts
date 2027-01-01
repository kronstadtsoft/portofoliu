import { useEffect, useRef } from 'react'
import { Alert, type AlertButton } from 'react-native'
import { useSession } from '@/lib/session'

/**
 * Asks in an alert of the system. Such an alert stays above the biometric lock and cannot be
 * closed from here, so an answer given while the app is locked does nothing.
 */
export function useAsk() {
  const { status } = useSession()
  const locked = useRef(false)
  useEffect(() => {
    locked.current = status === 'locked'
  }, [status])

  return (title: string, message: string, buttons: readonly AlertButton[]) =>
    Alert.alert(
      title,
      message,
      buttons.map((button) => ({
        ...button,
        onPress: () => {
          if (!locked.current) {
            button.onPress?.()
          }
        },
      })),
    )
}
