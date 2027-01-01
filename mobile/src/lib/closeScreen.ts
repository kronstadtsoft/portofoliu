import { router } from 'expo-router'

/** Closes a screen. One that a link opened before the member was let in has nothing under it. */
export function closeScreen(): void {
  if (router.canGoBack()) {
    router.back()
  } else {
    router.replace('/')
  }
}

/** Closes an editor and the page of the record it deleted, also when a link opened either. */
export function closeWithRecord(under: number): void {
  if (under >= 2) {
    router.dismiss(2)
    return
  }
  if (router.canDismiss()) {
    router.dismissAll()
  }
  router.replace('/')
}
