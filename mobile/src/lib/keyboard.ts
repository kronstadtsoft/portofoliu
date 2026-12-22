import { Keyboard } from 'react-native'

const KEYBOARD_WAIT_MS = 500

export interface BlurTarget {
  blur?: () => void
}

/**
 * Blurs any focused inputs and waits for the software keyboard to finish dismissing before
 * closing a sheet or navigating away, preventing iOS scroll/collection view crashes.
 */
export async function closeKeyboard(...fields: (BlurTarget | null | undefined)[]): Promise<void> {
  const hidden: { listener?: ReturnType<typeof Keyboard.addListener> } = {}
  const down = Keyboard.isVisible()
    ? new Promise<void>((resolve) => {
        hidden.listener = Keyboard.addListener('keyboardDidHide', () => resolve())
        setTimeout(resolve, KEYBOARD_WAIT_MS)
      })
    : Promise.resolve()
  for (const field of fields) {
    field?.blur?.()
  }
  Keyboard.dismiss()
  await down
  hidden.listener?.remove()
}
