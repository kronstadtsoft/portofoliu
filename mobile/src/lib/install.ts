import { File, Paths } from 'expo-file-system'

// iOS preserves Keychain items across app deletion, so a fresh install would otherwise resume an
// old session. A marker file in `Paths.document` is deleted with the app: its absence indicates
// the first launch of an install.
const MARKER = 'portofoliu-installed'

export function isFirstStartOfInstall(): boolean {
  try {
    const marker = new File(Paths.document, MARKER)
    if (marker.exists) {
      return false
    }
    marker.create()
    return true
  } catch {
    return false
  }
}
