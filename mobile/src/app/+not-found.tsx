import { useFocusEffect } from 'expo-router'
import { closeScreen } from '@/lib/closeScreen'

/** A link that names no screen leads to what lies under it: Net worth when it started the app. */
export default function NotFoundScreen() {
  // Only this screen goes. An editor under it may hold text that is not saved.
  useFocusEffect(closeScreen)
  return null
}
