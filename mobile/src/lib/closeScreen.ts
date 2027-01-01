import { router } from 'expo-router'

/** Closes a screen. One that a link opened before the member was let in has nothing under it. */
export function closeScreen(): void {
  if (router.canGoBack()) {
    router.back()
  } else {
    router.replace('/')
  }
}
