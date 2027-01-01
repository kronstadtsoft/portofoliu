import { router, useFocusEffect } from 'expo-router'

const openNetWorth = () => router.dismissTo('/')

/** A link that names no screen opens Net worth, as an alert about a deleted holding does. */
export default function NotFoundScreen() {
  // A redirect would put a second copy of the tabs on top of the first.
  useFocusEffect(openNetWorth)
  return null
}
