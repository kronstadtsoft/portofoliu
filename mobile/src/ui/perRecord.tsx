import { useLocalSearchParams } from 'expo-router'
import type { ComponentType } from 'react'

/**
 * A screen that starts over when it is opened for something else. A link can change the parameters
 * of a screen that is already open, which would then keep the text and the error of the record
 * before.
 */
export function perRecord(Screen: ComponentType): ComponentType {
  return function ScreenPerRecord() {
    return <Screen key={JSON.stringify(useLocalSearchParams())} />
  }
}
